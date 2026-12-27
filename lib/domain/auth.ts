// Passwords and tokens (plan 2.1 "Auth uses no library").
//
// Passwords: scrypt with a random 16-byte salt per user, compared in constant time.
// Tokens: 32 random bytes shown to the client once; the database keeps only their
// SHA-256, so a leaked database cannot be used to log in.

import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import type { Queryable } from "@/lib/db/client";
import { PASSWORD_MAX_LENGTH, SESSION_TTL_DAYS } from "@/lib/config";
import { DomainError } from "./errors";

// ---- Passwords ----

const SCRYPT_KEY_LENGTH = 64;
/** Node's defaults, written out so a stored hash never depends on a library default. */
const SCRYPT_OPTIONS: ScryptOptions = { N: 16384, r: 8, p: 1 };

function scryptAsync(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, SCRYPT_KEY_LENGTH, SCRYPT_OPTIONS, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** Returns "scrypt$<salt>$<hash>", both base64url. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltText, hashText] = stored.split("$");
  if (scheme !== "scrypt" || !saltText || !hashText) return false;
  const expected = Buffer.from(hashText, "base64url");
  const actual = await scryptAsync(password, Buffer.from(saltText, "base64url"));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * The hash of a random password nobody knows. Login checks it when the email does
 * not exist, so a missing account costs the same scrypt work as a wrong password.
 */
const DUMMY_PASSWORD_HASH =
  "scrypt$jxD2bW44rig9N_q4_dys1A$lXAhfxt33IdfvLLprF2LBVmE3EoojnfK8_kckyXMhuTi07Sg7J2DKTAHwCQIGtjFG7Z3Ak0X7AmXtJsLW3Xh5Q";

const INVALID_CREDENTIALS = () =>
  new DomainError("INVALID_CREDENTIALS", "Email or password is incorrect.", "Check both and try again.");

/** The user id for this email and password. One error for every failure, so emails do not leak. */
export async function authenticate(q: Queryable, email: unknown, password: unknown): Promise<string> {
  if (typeof email !== "string" || typeof password !== "string" || password.length > PASSWORD_MAX_LENGTH) {
    throw INVALID_CREDENTIALS();
  }
  const [user] = await q.query<{ id: string; password_hash: string }>(
    `SELECT id, password_hash FROM users WHERE email = $1 AND password_hash IS NOT NULL`,
    [email.trim().toLowerCase()],
  );
  const ok = await verifyPassword(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
  if (!user || !ok) throw INVALID_CREDENTIALS();
  return user.id;
}

// ---- Tokens ----

export type TokenKind = "session" | "mcp" | "eval";

const TOKEN_PREFIX = "twg_";
/** "twg_" + 43 base64url characters (32 bytes). Anything else is rejected before hashing. */
const TOKEN_PATTERN = /^twg_[A-Za-z0-9_-]{43}$/;

function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Creates a token and returns it in plain text. This is the only time it exists unhashed. */
export async function createToken(q: Queryable, userId: string, kind: TokenKind): Promise<string> {
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  // Sessions expire; MCP and eval tokens last until revoked (null days gives a null expiry).
  const days = kind === "session" ? SESSION_TTL_DAYS : null;
  await q.query(
    `INSERT INTO tokens (user_id, kind, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + $4::int * interval '1 day')`,
    [userId, kind, sha256Hex(token), days],
  );
  return token;
}

/**
 * The user id behind a token of one of the allowed kinds, or null if it is unknown,
 * expired or of another kind. Also records when the token was last used.
 */
export async function verifyToken(
  q: Queryable,
  token: string | null | undefined,
  kinds: readonly TokenKind[],
): Promise<string | null> {
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  const [row] = await q.query<{ user_id: string }>(
    `UPDATE tokens SET last_used_at = now()
     WHERE token_hash = $1 AND kind = ANY($2::text[]) AND (expires_at IS NULL OR expires_at > now())
     RETURNING user_id`,
    [sha256Hex(token), kinds],
  );
  return row?.user_id ?? null;
}

/** Deletes the token so it can never be used again. Unknown tokens are ignored. */
export async function revokeToken(q: Queryable, token: string | null | undefined): Promise<void> {
  if (!token || !TOKEN_PATTERN.test(token)) return;
  await q.query(`DELETE FROM tokens WHERE token_hash = $1`, [sha256Hex(token)]);
}
