// Users and profiles. Every user is created with their carts row in the same
// transaction (plan 2.3), placed at their city's centre (no geocoding), and has
// allergens split into dataset tags and unverifiable words.

import type { Db, Queryable } from "@/lib/db/client";
import {
  BUDGET_MAX_INR,
  BUDGET_MIN_INR,
  CITIES,
  CITY_CENTRES,
  DEFAULT_BUDGET_INR,
  DEFAULT_ETA_CAP_MINUTES,
  ETA_CAP_MAX_MINUTES,
  ETA_CAP_MIN_MINUTES,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  readEvalUsersDailyCap,
  type City,
} from "@/lib/config";
import { combineAllergens, normalizeAllergens, type AllergenSet } from "./allergens";
import { createToken, hashPassword } from "./auth";
import { normalizeCity } from "./city";
import { DIETS, isDiet, type Diet } from "./diet";
import { DomainError } from "./errors";

export type Profile = {
  id: string;
  email: string | null;
  name: string | null;
  is_eval: boolean;
  diet: Diet;
  allergens: string[];
  other_allergens: string[];
  city: City;
  address_line: string | null;
  lat: number;
  lng: number;
  budget_inr: number;
  eta_cap_minutes: number | null;
  food_notes: string | null;
  created_at: Date;
};

const PROFILE_COLUMNS = `id, email, name, is_eval, diet, allergens, other_allergens, city, address_line,
  lat, lng, budget_inr, eta_cap_minutes, food_notes, created_at`;

const UNIQUE_VIOLATION = "23505";

// ---- Input validation (request bodies are untrusted) ----

type Body = Record<string, unknown>;

function invalid(message: string, details?: Record<string, unknown>): DomainError {
  return new DomainError("INVALID_INPUT", message, "Fix the field and try again.", details);
}

/** The request body as an object. Arrays, null and other JSON values are refused. */
export function asBody(value: unknown): Body {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid("The request body must be a JSON object.");
  }
  return value as Body;
}

function rejectUnknownKeys(body: Body, allowed: readonly string[]): void {
  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw invalid(`Unknown field(s): ${unknown.join(", ")}.`, { unknown, allowed });
  }
}

/** Other ways people write a diet, after lowercasing and turning "-" and "_" into spaces. */
const DIET_SPELLINGS: Readonly<Record<string, Diet>> = {
  vegetarian: "veg",
  "pure veg": "veg",
  "pure vegetarian": "veg",
  "non veg": "nonveg",
  nonvegetarian: "nonveg",
  "non vegetarian": "nonveg",
  eggitarian: "eggetarian",
  egg: "eggetarian",
};

/** A vegan eats no dairy and no egg. We have no vegan diet, so it is veg plus these allergens. */
const VEGAN_ALLERGENS = ["dairy", "egg"];

/** A diet, plus allergens the diet implies (only "vegan" has any). */
type ParsedDiet = { diet: Diet; impliedAllergens: string[] };

function parseDiet(value: unknown): ParsedDiet {
  // "Non-Veg", "non_veg" and "non  veg" all become "non veg".
  const text = typeof value === "string" ? value.trim().toLowerCase().replace(/[\s_-]+/g, " ") : value;
  if (text === "vegan") return { diet: "veg", impliedAllergens: VEGAN_ALLERGENS };
  const diet = typeof text === "string" && Object.hasOwn(DIET_SPELLINGS, text) ? DIET_SPELLINGS[text] : text;
  if (!isDiet(diet)) throw invalid(`diet must be one of: ${DIETS.join(", ")}.`, { allowed: DIETS });
  return { diet, impliedAllergens: [] };
}

function parseCity(value: unknown): City {
  const city = normalizeCity(value);
  if (!city) throw invalid(`city must be one of: ${CITIES.join(", ")}.`, { allowed: CITIES });
  return city;
}

const MAX_ALLERGEN_ENTRIES = 30;
/** Long enough for a sentence such as "I am severely allergic to peanuts and all tree nuts". */
const MAX_ALLERGEN_LENGTH = 200;

/** A list of allergen words (a single string is also accepted). Missing means none. */
function allergenList(value: unknown, field: string): string[] {
  if (value === undefined || value === null) return [];
  const list = typeof value === "string" ? [value] : value;
  const ok =
    Array.isArray(list) &&
    list.length <= MAX_ALLERGEN_ENTRIES &&
    list.every((a) => typeof a === "string" && a.length <= MAX_ALLERGEN_LENGTH);
  if (!ok) {
    throw invalid(
      `${field} must be a list of up to ${MAX_ALLERGEN_ENTRIES} strings of at most ${MAX_ALLERGEN_LENGTH} characters, ` +
        "for example [\"peanut\", \"milk\"].",
    );
  }
  return list;
}

/** The allergens from the body, plus any the diet implies ("vegan" adds dairy and egg). */
function parseAllergens(value: unknown, diet: ParsedDiet): AllergenSet {
  return normalizeAllergens([...allergenList(value, "allergens"), ...diet.impliedAllergens]);
}

/** A whole number in [min, max]; digit strings such as "500" are accepted too. */
function parseWholeNumber(value: unknown, field: string, min: number, max: number): number {
  const number = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
  if (typeof number !== "number" || !Number.isInteger(number) || number < min || number > max) {
    throw invalid(`${field} must be a whole number from ${min} to ${max}.`, { min, max });
  }
  return number;
}

/** Optional text: missing, null or blank becomes null. */
function parseText(value: unknown, field: string, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > maxLength) {
    throw invalid(`${field} must be text of at most ${maxLength} characters.`);
  }
  return value.trim() || null;
}

function parseEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw invalid("email must be a valid email address.");
  }
  return email;
}

function parsePassword(value: unknown): string {
  if (typeof value !== "string" || value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) {
    throw invalid(`password must be ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters.`);
  }
  return value;
}

const parseBudget = (value: unknown) => parseWholeNumber(value, "budget", BUDGET_MIN_INR, BUDGET_MAX_INR);

/** null clears the cap ("no limit"). */
function parseEtaCap(value: unknown): number | null {
  if (value === null) return null;
  return parseWholeNumber(value, "eta_cap_minutes", ETA_CAP_MIN_MINUTES, ETA_CAP_MAX_MINUTES);
}

// ---- Creating users ----

type NewUser = {
  email: string | null;
  passwordHash: string | null;
  name: string | null;
  isEval: boolean;
  diet: Diet;
  allergens: AllergenSet;
  city: City;
  addressLine: string | null;
  budgetInr: number;
  etaCapMinutes: number | null;
  foodNotes: string | null;
};

/** Inserts the user and their empty cart. Call inside a transaction. */
async function insertUser(q: Queryable, user: NewUser): Promise<string> {
  const centre = CITY_CENTRES[user.city];
  const [row] = await q.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, name, is_eval, diet, allergens, other_allergens,
                        city, address_line, lat, lng, budget_inr, eta_cap_minutes, food_notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     RETURNING id`,
    [
      user.email, user.passwordHash, user.name, user.isEval, user.diet,
      user.allergens.known, user.allergens.unverifiable, user.city, user.addressLine,
      centre.lat, centre.lng, user.budgetInr, user.etaCapMinutes, user.foodNotes,
    ],
  );
  await q.query(`INSERT INTO carts (user_id) VALUES ($1)`, [row.id]);
  return row.id;
}

const SIGNUP_FIELDS = [
  "email", "password", "name", "diet", "allergens", "city", "address_line", "budget_inr", "eta_cap_minutes", "food_notes",
] as const;

/** Web signup. Returns the new user's id. A taken email gives EMAIL_TAKEN, even under a race. */
export async function createWebUser(db: Db, input: unknown): Promise<string> {
  const body = asBody(input);
  rejectUnknownKeys(body, SIGNUP_FIELDS);
  const diet = parseDiet(body.diet);
  const user: NewUser = {
    email: parseEmail(body.email),
    passwordHash: null,
    name: parseText(body.name, "name", 100),
    isEval: false,
    diet: diet.diet,
    allergens: parseAllergens(body.allergens, diet),
    city: parseCity(body.city),
    addressLine: parseText(body.address_line, "address_line", 300),
    budgetInr: body.budget_inr === undefined ? DEFAULT_BUDGET_INR : parseBudget(body.budget_inr),
    etaCapMinutes: body.eta_cap_minutes === undefined ? DEFAULT_ETA_CAP_MINUTES : parseEtaCap(body.eta_cap_minutes),
    foodNotes: parseText(body.food_notes, "food_notes", 500),
  };
  // Hash only after validation, so bad requests cost no scrypt work.
  user.passwordHash = await hashPassword(parsePassword(body.password));

  try {
    return await db.tx((q) => insertUser(q, user));
  } catch (err) {
    // The unique index decides between two simultaneous signups: the second waits
    // for the first to commit, then fails here.
    if ((err as { code?: unknown }).code === UNIQUE_VIOLATION) {
      throw new DomainError("EMAIL_TAKEN", "An account with this email already exists.", "Log in instead.");
    }
    throw err;
  }
}

// ---- POST /api/eval/token ----

/**
 * Names a client may use for the allergens and the budget. The contract says
 * "allergens" and "budget"; the others are common near misses. Several allergen
 * fields are joined, so an allergy is never dropped because of its field name.
 */
const EVAL_ALLERGEN_KEYS = ["allergens", "allergies", "allergy", "allergen"];
const EVAL_BUDGET_KEYS = ["budget", "budget_inr", "max_budget"];

/**
 * Any other field that looks like an allergen or budget field ("food_allergies",
 * "budgetInr") is refused, naming the right field. Ignoring it would silently
 * create a user without the allergy.
 */
function refuseNearMissKeys(body: Body): void {
  for (const key of Object.keys(body)) {
    const lower = key.toLowerCase();
    if (lower.includes("allerg") && !EVAL_ALLERGEN_KEYS.includes(key)) {
      throw invalid(`Unknown field "${key}": send allergies as "allergens", a list such as ["peanut"].`, {
        field: key,
        use: "allergens",
      });
    }
    if (lower.includes("budget") && !EVAL_BUDGET_KEYS.includes(key)) {
      throw invalid(`Unknown field "${key}": send the budget as "budget", a whole number of rupees.`, {
        field: key,
        use: "budget",
      });
    }
  }
}

/** The budget from whichever budget field was sent. Two different values are refused. */
function evalBudget(body: Body): number {
  const budgets = EVAL_BUDGET_KEYS.filter((key) => body[key] !== undefined && body[key] !== null).map((key) =>
    parseWholeNumber(body[key], key, BUDGET_MIN_INR, BUDGET_MAX_INR),
  );
  if (budgets.length === 0) return DEFAULT_BUDGET_INR;
  if (budgets.some((b) => b !== budgets[0])) throw invalid("Two different budgets were sent; send one \"budget\".");
  return budgets[0];
}

/**
 * A fresh user with the given profile and an eval bearer token.
 * Unknown fields are ignored so any reasonable client works, except near misses
 * of the allergen and budget fields (see refuseNearMissKeys). Eval users have no
 * delivery-time cap and sit at their city's centre.
 */
export async function createEvalUser(db: Db, input: unknown): Promise<{ userId: string; token: string }> {
  const body = asBody(input);
  refuseNearMissKeys(body);
  const diet = parseDiet(body.diet);
  const allergenWords = EVAL_ALLERGEN_KEYS.flatMap((key) => allergenList(body[key], key));
  const user: NewUser = {
    email: null,
    passwordHash: null,
    name: null,
    isEval: true,
    diet: diet.diet,
    allergens: normalizeAllergens([...allergenWords, ...diet.impliedAllergens]),
    city: parseCity(body.city),
    addressLine: null,
    budgetInr: evalBudget(body),
    etaCapMinutes: null,
    foodNotes: null,
  };

  // A soft cap: two requests at the same moment can both pass. It only limits abuse.
  const cap = readEvalUsersDailyCap();
  const [recent] = await db.query<{ n: number }>(
    `SELECT count(*) AS n FROM users WHERE is_eval AND created_at > now() - interval '24 hours'`,
  );
  if (recent.n >= cap) {
    throw new DomainError("RATE_LIMITED", "Too many test users were created in the last 24 hours.", "Try again later.", {
      cap,
    });
  }

  return db.tx(async (q) => {
    const userId = await insertUser(q, user);
    return { userId, token: await createToken(q, userId, "eval") };
  });
}

// ---- Reading and updating profiles ----

export async function getProfile(q: Queryable, userId: string): Promise<Profile> {
  const [profile] = await q.query<Profile>(`SELECT ${PROFILE_COLUMNS} FROM users WHERE id = $1`, [userId]);
  if (!profile) throw new DomainError("UNAUTHORIZED", "Your account no longer exists.", "Sign up again.");
  return profile;
}

/** Fields a user may change. Email, password, ids and is_eval are never accepted here. */
const PROFILE_FIELDS = [
  "name", "diet", "allergens", "city", "address_line", "budget_inr", "eta_cap_minutes", "food_notes",
] as const;

/**
 * Applies a partial profile update, validated like signup. The user comes from the
 * session (`userId`), never from the body: a body with "id" or "user_id" is refused.
 */
export async function updateProfile(q: Queryable, userId: string, input: unknown): Promise<Profile> {
  const body = asBody(input);
  rejectUnknownKeys(body, PROFILE_FIELDS);

  // Column names below come only from this code, never from the request.
  const sets: string[] = [];
  const params: unknown[] = [];
  const set = (column: string, value: unknown) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };

  // null would silently clear every allergy; clearing them takes an explicit [].
  if (body.allergens === null) {
    throw invalid("allergens cannot be null. Send [] to clear them, or leave the field out to keep them.");
  }

  if (body.name !== undefined) set("name", parseText(body.name, "name", 100));
  const diet = body.diet === undefined ? null : parseDiet(body.diet);
  if (diet) set("diet", diet.diet);

  // "vegan" adds dairy and egg. If no allergens were sent, they are added to the saved ones.
  let allergens: AllergenSet | null = null;
  if (body.allergens !== undefined) {
    allergens = normalizeAllergens(allergenList(body.allergens, "allergens"));
  } else if (diet && diet.impliedAllergens.length > 0) {
    const saved = await getProfile(q, userId);
    allergens = normalizeAllergens([...saved.allergens, ...saved.other_allergens]);
  }
  if (allergens) {
    allergens = combineAllergens(allergens, normalizeAllergens(diet?.impliedAllergens ?? []));
    set("allergens", allergens.known);
    set("other_allergens", allergens.unverifiable);
  }
  if (body.city !== undefined) {
    const city = parseCity(body.city);
    set("city", city);
    set("lat", CITY_CENTRES[city].lat);
    set("lng", CITY_CENTRES[city].lng);
  }
  if (body.address_line !== undefined) set("address_line", parseText(body.address_line, "address_line", 300));
  if (body.budget_inr !== undefined) set("budget_inr", parseBudget(body.budget_inr));
  if (body.eta_cap_minutes !== undefined) set("eta_cap_minutes", parseEtaCap(body.eta_cap_minutes));
  if (body.food_notes !== undefined) set("food_notes", parseText(body.food_notes, "food_notes", 500));

  if (sets.length === 0) return getProfile(q, userId);

  params.push(userId);
  const id = `$${params.length}`;
  // A different address makes any open preview out of date, as a cart change does. One
  // statement, so the address and the version always change together.
  let raiseCartVersion = "";
  if (body.address_line !== undefined) {
    const address = `$${sets.findIndex((s) => s.startsWith("address_line")) + 1}`;
    raiseCartVersion = `WITH moved AS (
      UPDATE carts SET version = version + 1, updated_at = now()
       WHERE user_id = ${id} AND EXISTS (SELECT 1 FROM users WHERE id = ${id} AND address_line IS DISTINCT FROM ${address}))`;
  }
  const [profile] = await q.query<Profile>(
    `${raiseCartVersion} UPDATE users SET ${sets.join(", ")} WHERE id = ${id} RETURNING ${PROFILE_COLUMNS}`,
    params,
  );
  if (!profile) throw new DomainError("UNAUTHORIZED", "Your account no longer exists.", "Sign up again.");
  return profile;
}
