// The limits that apply to one request: the saved profile, plus what the user said
// in chat (cart extras, amendment L2), plus what this call passes. Chat and call
// arguments can only tighten the profile, never loosen it. Read-only, so cart and
// checkout code can call it with the Queryable of their transaction.

import { BUDGET_MAX_INR, CITY_CENTRES, DEFAULT_ETA_CAP_MINUTES, ETA_CAP_MAX_MINUTES, type City, type LatLng } from "@/lib/config";
import type { Queryable } from "@/lib/db/client";
import {
  allergenLabel,
  checkDishAllergens,
  combineAllergens,
  normalizeAllergens,
  type AllergenDish,
  type AllergenSet,
  type AllergenTag,
} from "./allergens";
import { dietBlockReason, isDiet, resolveDiet, stricterDiet, type Diet, type DietDish } from "./diet";
import { DomainError } from "./errors";

export const BUDGET_MODES = ["strict", "flexible"] as const;
export type BudgetMode = (typeof BUDGET_MODES)[number];

/** Limits for a request on top of the profile (plan 2.5 "CONS"). */
export type RequestConstraints = {
  avoid_allergens?: string[] | null;
  diet?: Diet | null;
  max_total?: number | null;
  budget_mode?: BudgetMode | null;
  max_eta_minutes?: number | null;
};

export type EffectiveConstraints = {
  city: City;
  location: LatLng;
  profileDiet: Diet;
  /** Strictest of profile, cart extra_diet and the request. */
  diet: Diet;
  profileAllergens: AllergenSet;
  /** Stated in chat: cart extra_allergens plus this request. */
  sessionAllergens: AllergenSet;
  /** profile ∪ session. Use this for every safety check. */
  allergens: AllergenSet;
  /** The profile's per-order budget (second-confirmation limit input). */
  budgetInr: number;
  /** The user's "under ₹X" for this request, if any. */
  maxTotal: number | null;
  budgetMode: BudgetMode;
  /** The user's own time limit: the request's if given (amendment L14), else the profile cap, else 30. */
  etaLimitMinutes: number;
  /** True if etaLimitMinutes came from this request; search then tries it as the first tier. */
  etaLimitFromRequest: boolean;
  /** True if the user never set a time limit, so etaLimitMinutes is our own default. */
  etaLimitIsDefault: boolean;
  notes: string[];
};

type UserRow = {
  diet: string;
  allergens: string[];
  other_allergens: string[];
  city: string;
  lat: number | null;
  lng: number | null;
  budget_inr: number;
  eta_cap_minutes: number | null;
  extra_allergens: string[] | null;
  extra_diet: string | null;
};

const MAX_ALLERGEN_ENTRIES = 30;
const MAX_ALLERGEN_LENGTH = 100;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalid(message: string): DomainError {
  return new DomainError("INVALID_INPUT", message, "Fix the argument and call again.");
}

function isWholeNumberIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

/** Checks the request limits at the trust boundary; null and undefined mean "not given". */
export function validateRequestConstraints(request: RequestConstraints): void {
  const { avoid_allergens, diet, max_total, budget_mode, max_eta_minutes } = request;
  if (avoid_allergens != null) {
    const ok =
      Array.isArray(avoid_allergens) &&
      avoid_allergens.length <= MAX_ALLERGEN_ENTRIES &&
      avoid_allergens.every((a) => typeof a === "string" && a.length <= MAX_ALLERGEN_LENGTH);
    if (!ok) throw invalid(`avoid_allergens must be a list of at most ${MAX_ALLERGEN_ENTRIES} short strings.`);
  }
  if (diet != null && !isDiet(diet)) throw invalid("diet must be one of veg, jain, eggetarian, nonveg.");
  if (max_total != null && !isWholeNumberIn(max_total, 1, BUDGET_MAX_INR)) {
    throw invalid(`max_total must be a whole number of rupees from 1 to ${BUDGET_MAX_INR}.`);
  }
  if (budget_mode != null && !(BUDGET_MODES as readonly string[]).includes(budget_mode)) {
    throw invalid("budget_mode must be 'strict' or 'flexible'.");
  }
  if (max_eta_minutes != null && !isWholeNumberIn(max_eta_minutes, 1, ETA_CAP_MAX_MINUTES)) {
    throw invalid(`max_eta_minutes must be a whole number from 1 to ${ETA_CAP_MAX_MINUTES}.`);
  }
}

export function unknownUser(): DomainError {
  return new DomainError("UNAUTHORIZED", "Unknown user.", "Sign in again or get a new token.");
}

/** User ids are uuids; anything else is refused before it reaches SQL. */
export function isUserId(userId: unknown): userId is string {
  return typeof userId === "string" && UUID_PATTERN.test(userId);
}

async function loadUserRow(q: Queryable, userId: string): Promise<UserRow> {
  const unauthorized = unknownUser();
  if (!isUserId(userId)) throw unauthorized;
  const rows = await q.query<UserRow>(
    `SELECT u.diet, u.allergens, u.other_allergens, u.city, u.lat, u.lng, u.budget_inr, u.eta_cap_minutes,
            c.extra_allergens, c.extra_diet
       FROM users u LEFT JOIN carts c ON c.user_id = u.id
      WHERE u.id = $1`,
    [userId],
  );
  if (rows.length === 0) throw unauthorized;
  return rows[0];
}

export async function loadConstraints(
  q: Queryable,
  userId: string,
  request: RequestConstraints = {},
): Promise<EffectiveConstraints> {
  validateRequestConstraints(request);
  const row = await loadUserRow(q, userId);
  const notes: string[] = [];

  const city = row.city as City; // the users.city check allows only the six cities
  const location = row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : CITY_CENTRES[city];

  const profileDiet = row.diet as Diet; // the users.diet check allows only the four diets
  const savedDiet = isDiet(row.extra_diet) ? stricterDiet(profileDiet, row.extra_diet) : profileDiet;
  const resolved = resolveDiet(savedDiet, request.diet);
  if (resolved.note) notes.push(`Requested diet ${request.diet} ignored: ${resolved.note}.`);

  const profileAllergens = normalizeAllergens([...row.allergens, ...row.other_allergens]);
  const sessionAllergens = normalizeAllergens([...(row.extra_allergens ?? []), ...(request.avoid_allergens ?? [])]);

  const maxTotal = request.max_total ?? null;
  if (maxTotal === null && request.budget_mode) notes.push("budget_mode ignored: no max_total was given.");

  // Time is a preference, not a safety rule: a stated limit replaces the saved cap (L14).
  const requestEta = request.max_eta_minutes ?? null;

  return {
    city,
    location,
    profileDiet,
    diet: resolved.diet,
    profileAllergens,
    sessionAllergens,
    allergens: combineAllergens(profileAllergens, sessionAllergens),
    budgetInr: row.budget_inr,
    maxTotal,
    budgetMode: request.budget_mode ?? "flexible",
    etaLimitMinutes: requestEta ?? row.eta_cap_minutes ?? DEFAULT_ETA_CAP_MINUTES,
    etaLimitFromRequest: requestEta !== null,
    etaLimitIsDefault: requestEta === null && row.eta_cap_minutes === null,
    notes,
  };
}

/** The limits as reported back to the client in every search and menu result. */
export function appliedSummary(c: EffectiveConstraints) {
  return {
    diet: c.diet,
    allergens: c.allergens.known,
    unverified_allergens: c.allergens.unverifiable,
    saved_budget: c.budgetInr,
    max_total: c.maxTotal,
    budget_mode: c.maxTotal === null ? null : c.budgetMode,
    eta_limit_used: c.etaLimitMinutes,
  };
}

export type JudgedDish = DietDish & AllergenDish;

export type DishVerdict = {
  allowed: boolean;
  /** Plain words, e.g. "not vegetarian", "contains peanut (your allergen)". */
  reasons: string[];
  /** Each tagged allergen conflict and where the user stated it. */
  conflicts: Array<{ allergen: AllergenTag; source: "profile" | "session" }>;
  /** Blocked only by the fish rule (UNVERIFIABLE_ALLERGEN_RISK). */
  fishRisk: boolean;
};

/** Whether this user may have this dish: diet and allergens. The one check every path uses. */
export function judgeDish(c: EffectiveConstraints, dish: JudgedDish, restaurantCuisine: string): DishVerdict {
  const reasons: string[] = [];
  const dietReason = dietBlockReason(c.diet, dish);
  if (dietReason) reasons.push(dietReason);

  const check = checkDishAllergens(dish, restaurantCuisine, c.allergens);
  const conflicts = check.conflicts.map((allergen) => ({
    allergen,
    source: c.profileAllergens.known.includes(allergen) ? ("profile" as const) : ("session" as const),
  }));
  for (const { allergen } of conflicts) reasons.push(`contains ${allergenLabel(allergen)} (your allergen)`);
  if (check.fishRisk) reasons.push("may contain fish (your allergen; fish is not tagged, so fish dishes and seafood kitchens are excluded)");

  return { allowed: reasons.length === 0, reasons, conflicts, fishRisk: check.fishRisk };
}
