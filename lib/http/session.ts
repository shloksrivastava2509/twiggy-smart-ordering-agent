// The web session: a random token in an httpOnly cookie, stored hashed in the
// tokens table (kind "session"). Only web routes read it; MCP uses bearer tokens.

import type { NextRequest, NextResponse } from "next/server";
import type { Queryable } from "@/lib/db/client";
import { SESSION_COOKIE_NAME, SESSION_TTL_DAYS } from "@/lib/config";
import { verifyToken } from "@/lib/domain/auth";
import { DomainError } from "@/lib/domain/errors";

export function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true, // page scripts cannot read it
    sameSite: "lax", // not sent on cross-site POSTs, which blocks CSRF on our POST routes
    path: "/",
    // Browsers drop Secure cookies on plain http, so only production requires https.
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
}

export function readSessionToken(req: NextRequest): string | undefined {
  return req.cookies.get(SESSION_COOKIE_NAME)?.value;
}

/** The logged-in user's id, or null if there is no valid, unexpired session. */
export function getSessionUserId(q: Queryable, req: NextRequest): Promise<string | null> {
  return verifyToken(q, readSessionToken(req), ["session"]);
}

/** The logged-in user's id; otherwise UNAUTHORIZED (401). */
export async function requireSessionUser(q: Queryable, req: NextRequest): Promise<string> {
  const userId = await getSessionUserId(q, req);
  if (!userId) throw new DomainError("UNAUTHORIZED", "You are not logged in.", "Log in and try again.");
  return userId;
}
