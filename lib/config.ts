// Every product constant in one place. Values come from docs/requirements.md
// section 4 and docs/plan.md (lead amendments override the plan).

// ---- Money (whole rupees) ----
export const GST_PERCENT = 5;
export const DELIVERY_FEE_INR = 30;
export const DEFAULT_BUDGET_INR = 2000;
/** Totals above min(budget, this) need a second explicit confirmation. */
export const SECOND_CONFIRMATION_CAP_INR = 2000;
/** "Under ₹X" in flexible mode may offer up to X + this, flagged. */
export const FLEXIBLE_BUDGET_MARGIN_INR = 50;
export const PAYMENT_METHOD = "COD";

// ---- Limits ----
export const MAX_QUANTITY_PER_LINE = 20;
export const SEARCH_DEFAULT_LIMIT = 8;
export const SEARCH_MAX_LIMIT = 20;
export const SEARCH_MAX_DISHES_PER_RESTAURANT = 5;
export const MAX_SPICE_LEVEL = 5;
export const DEFAULT_ETA_CAP_MINUTES = 30;

// ---- Confirmation ids ----
export const CONFIRMATION_TTL_SECONDS = 10 * 60;

// ---- Delivery time ----
/** Pickup and handover time added to every trip. */
export const ETA_BASE_MINUTES = 5;
/** About 24 km/h straight-line, roughly 18 km/h on real roads. */
export const ETA_MINUTES_PER_KM = 2.5;
/** Search tries each tier in turn; beyond the last one the user is asked first. */
export const ETA_TIERS_MINUTES = [30, 40, 50] as const;
export type EtaTier = (typeof ETA_TIERS_MINUTES)[number];
export const ETA_WARNING_MINUTES = 50;

// ---- Cities ----
export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export type City = (typeof CITIES)[number];

export type LatLng = { lat: number; lng: number };

/** Eval users and web users are placed at their city's centre (no geocoding). */
export const CITY_CENTRES: Readonly<Record<City, LatLng>> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

/** Lowercase, single-spaced spellings that users type for each city. */
export const CITY_ALIASES: Readonly<Record<string, City>> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  hyderabad: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
  poona: "Pune",
};

// ---- Order status simulator (amendment L7) ----
export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;
export type ScheduledStatus = (typeof ORDER_STATUSES)[number];

/** Seconds after placed_at at which each status is reached. */
export const STATUS_SCHEDULE: ReadonlyArray<{ status: ScheduledStatus; offsetSeconds: number }> = [
  { status: "PLACED", offsetSeconds: 0 },
  { status: "ACCEPTED", offsetSeconds: 20 },
  { status: "PREPARING", offsetSeconds: 75 },
  { status: "OUT_FOR_DELIVERY", offsetSeconds: 130 },
  { status: "DELIVERED", offsetSeconds: 180 },
];

function offsetOf(status: ScheduledStatus): number {
  const entry = STATUS_SCHEDULE.find((e) => e.status === status);
  if (!entry) throw new Error(`STATUS_SCHEDULE has no ${status} entry`);
  return entry.offsetSeconds;
}

/** Cancelling is allowed until PREPARING, so the window is derived, not repeated. */
export const CANCEL_WINDOW_SECONDS = offsetOf("PREPARING");
export const DELIVERY_AFTER_SECONDS = offsetOf("DELIVERED");

// ---- LLM settings, read from the environment ----
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export type LlmConfig = {
  model: string;
  priceInPerMillionUsd: number;
  priceOutPerMillionUsd: number;
  usdToInr: number;
};

type Env = Readonly<Record<string, string | undefined>>;

/** Reads a non-negative number; a malformed value is an error, not a silent default. */
function readNumber(env: Env, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a non-negative number, got "${raw}"`);
  }
  return value;
}

/** Read at call time so tests and scripts can pass their own environment. */
export function readLlmConfig(env: Env = process.env): LlmConfig {
  return {
    model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
    priceInPerMillionUsd: readNumber(env, "PRICE_IN_PER_M_USD", 0.3),
    priceOutPerMillionUsd: readNumber(env, "PRICE_OUT_PER_M_USD", 2.5),
    usdToInr: readNumber(env, "USD_INR", 85),
  };
}

// ---- Chat limits, per user ----
export const CHAT_MESSAGES_PER_MINUTE = 12;
export const CHAT_MESSAGES_PER_DAY = 200;

// ---- Accounts and auth ----
export const SESSION_TTL_DAYS = 30;
export const SESSION_COOKIE_NAME = "twiggy_session";
export const PASSWORD_MIN_LENGTH = 8;
/** scrypt's cost grows with input length, so very long passwords are refused. */
export const PASSWORD_MAX_LENGTH = 200;
/**
 * The cap is shared by everyone, so it is set high enough that nobody can use it
 * up before the judges' tests run. It only stops runaway scripts filling the database.
 */
export const DEFAULT_EVAL_USERS_DAILY_CAP = 50000;

/** Eval users that /api/eval/token may create per rolling 24 hours (EVAL_USERS_DAILY_CAP). */
export function readEvalUsersDailyCap(env: Env = process.env): number {
  return readNumber(env, "EVAL_USERS_DAILY_CAP", DEFAULT_EVAL_USERS_DAILY_CAP);
}

/** Matches the users.budget_inr check in lib/db/schema.sql. */
export const BUDGET_MIN_INR = 1;
export const BUDGET_MAX_INR = 100000;
export const ETA_CAP_MIN_MINUTES = 1;
export const ETA_CAP_MAX_MINUTES = 240;
