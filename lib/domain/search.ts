// search_restaurants (docs/plan.md section 2.5 item 1).
//
// A city has 500 dishes, so one query loads them all and the filtering happens
// here, with the same diet and allergen check (judgeDish) that cart and checkout use.
// An unsafe dish is removed before anything else looks at it.
// Query reading is in query.ts; the notes and next_step wording in search-wording.ts.

import {
  ETA_TIERS_MINUTES,
  ETA_WARNING_MINUTES,
  FLEXIBLE_BUDGET_MARGIN_INR,
  SEARCH_DEFAULT_LIMIT,
  SEARCH_MAX_DISHES_PER_RESTAURANT,
  SEARCH_MAX_LIMIT,
} from "@/lib/config";
import type { Queryable } from "@/lib/db/client";
import { combineAllergens, normalizeAllergens } from "./allergens";
import {
  appliedSummary,
  judgeDish,
  loadConstraints,
  type EffectiveConstraints,
  type RequestConstraints,
} from "./constraints";
import type { Ctx } from "./context";
import { isDishAllowedForDiet, stricterDiet } from "./diet";
import { DomainError } from "./errors";
import { dishEtaMinutes, haversineKm, travelMinutes } from "./eta";
import { singleUnitTotal } from "./pricing";
import { CUISINES, parseQuery, sameWord, tokenize, type Cuisine, type ParsedQuery } from "./query";
import { sanitizeDescription } from "./sanitize";
import { parseBudget, statedEtaLimit } from "./stated-limits";
import { searchWording, type FunnelStep } from "./search-wording";

// Re-exported so imports of these from search.ts keep working.
export { CUISINES, parseQuery, type Cuisine, type ParsedQuery };

export const MAX_QUERY_LENGTH = 200;

export const SORTED_BY = "rating (high first), then ETA (fast first), then all-in price (low first), then dish id";
export const SORTED_BY_FASTEST = "ETA (fast first), then rating, then all-in price, then dish id";
export const SORTED_BY_CHEAPEST = "all-in price (low first), then rating, then ETA, then dish id";
export const SORTED_BY_PARTIAL = `query words matched (most first), then ${SORTED_BY}`;

export type SearchInput = RequestConstraints & {
  query?: string | null;
  cuisine?: Cuisine | null;
  veg_only?: boolean | null;
  max_price?: number | null;
  min_rating?: number | null;
  min_spice?: number | null;
  max_spice?: number | null;
  limit?: number | null;
};

export type SearchDish = {
  id: string;
  name: string;
  price: number;
  single_unit_total: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
  over_requested_budget_by?: number;
  exceeds_user_eta_limit?: true;
};

export type SearchRestaurant = {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  is_open: boolean;
  distance_km: number;
  eta_minutes: number;
  description: string;
  description_flagged: boolean;
  matching_dishes: SearchDish[];
};

export type Funnel = Record<FunnelStep, number> & {
  /** The first step that left nothing, or null. */
  blocked_by: FunnelStep | null;
};

export type SearchResult = {
  city: string;
  applied: ReturnType<typeof appliedSummary> & {
    query_words: string[];
    cuisines: string[];
    /** Limits read from the query text because no argument gave them, e.g. ["max_total", "budget_mode"]. */
    limits_from_query: string[];
  };
  eta_tier_used: number | null;
  restaurants: SearchRestaurant[];
  total_matches: number;
  match_quality: "exact" | "partial" | "none";
  funnel: Funnel;
  sorted_by: string;
  notes: string[];
  message: string;
  next_step: string;
};

// ---------------------------------------------------------------------------
// The search

/**
 * Steps: read the query, load the user's limits, load the city's dishes, then
 * match the query exactly; if nothing safe is left, match any query word
 * (partial); if still nothing, offer any safe dish as an alternative.
 * Within each try: open → diet → allergens → budget ladder → ETA ladder.
 */
export async function searchRestaurants(ctx: Ctx, input: SearchInput = {}): Promise<SearchResult> {
  validateSearchInput(input);
  const stated = readStatedLimits(input);
  const allRestaurants = await loadRestaurantNames(ctx.db);
  const parsed = parseQuery(input.query ?? "", restaurantBaseNames(allRestaurants));
  const loaded = await loadConstraints(ctx.db, ctx.userId, stated.request);
  const { c, filters, queryNotes } = applyQueryWords(loaded, parsed, input, stated);

  const rows = await loadCityCatalog(ctx.db, c.city);
  const all = rows.map((row) => toCandidate(row, c));
  const namedRestaurants = findNamedRestaurants(parsed.restaurants, allRestaurants, c.city);
  queryNotes.push(...namedRestaurants.map((r) => r.note));
  // Restaurants named in the query that are in the user's city (open or closed).
  const named = new Set(namedRestaurants.flatMap((r) => (r.inCity ? [r.id!] : [])));
  const byRestaurant = parsed.restaurants.length > 0;
  const hasFoodWord = parsed.dishWords.length > 0 || parsed.cuisines.length > 0 || byRestaurant || !!input.cuisine;

  const run = (mode: MatchMode) => runStage(all, { parsed, byRestaurant, named, filters, c, mode });
  const exact = run("exact");
  let chosen = exact;
  // At a named restaurant, "partial" is the rest of its menu; elsewhere it needs a second dish word to drop.
  const canBePartial = byRestaurant ? parsed.dishWords.length + parsed.cuisines.length > 0 : parsed.dishWords.length > 1;
  if (chosen.rows.length === 0 && canBePartial) chosen = run("partial");
  if (chosen.rows.length === 0 && hasFoodWord) chosen = run("any");

  const fastestFirst = chosen.tier === null;
  // The saved budget does not hide dishes, but those within it come first (unless this request has its own limit).
  const savedBudget = c.maxTotal === null ? c.budgetInr : null;
  const sorted = [...chosen.rows].sort((a, b) => compareCandidates(a, b, { mode: chosen.mode, fastestFirst, cheapestFirst: parsed.cheapestFirst, savedBudget }));
  const limit = Math.min(input.limit ?? SEARCH_DEFAULT_LIMIT, SEARCH_MAX_LIMIT);
  const restaurants = groupByRestaurant(sorted, c, limit);
  const matchQuality = chosen.mode === "any" ? "none" : chosen.mode;

  const wording = searchWording({
    city: c.city,
    request: describeRequest(parsed, input),
    constraintNotes: c.notes,
    queryNotes,
    hasFoodWord,
    hasOtherPreference:
      parsed.diet !== null || parsed.avoid.length > 0 || parsed.minSpice !== null || parsed.maxSpice !== null ||
      input.min_spice != null || input.max_spice != null || parsed.nonVeg,
    matchQuality,
    exactBlockedBy: exact.funnel.blocked_by,
    exactMatchedCount: exact.funnel.matched_query,
    dishCount: sorted.length,
    restaurantCount: restaurants.length,
    lastTier: chosen.lastTier,
    tierUsed: chosen.tier,
    fastestEta: sorted.length > 0 ? sorted[0].etaMinutes : null,
    moreWithin50: Math.max(0, chosen.within50 - sorted.length),
    maxTotal: c.maxTotal,
    overBudget: chosen.overBudget,
    savedBudget,
    someOverSavedBudget:
      savedBudget !== null && restaurants.some((r) => r.matching_dishes.some((d) => d.single_unit_total > savedBudget)),
    namedRestaurants: namedRestaurants.flatMap((r) => (r.inCity ? [r.name] : [])),
    cheapestFirst: parsed.cheapestFirst,
    etaLimit: c.etaLimitMinutes,
    someExceedEtaLimit: restaurants.some((r) => r.matching_dishes.some((d) => d.exceeds_user_eta_limit)),
    unverifiable: c.allergens.unverifiable,
    someDescriptionFlagged: restaurants.some((r) => r.description_flagged),
    unsaved: unsavedLimits(input, parsed, c),
    otherCityRestaurants: namedRestaurants.flatMap((r) => (r.otherCity ? [`${r.name} is in ${r.otherCity}`] : [])),
  });

  return {
    city: c.city,
    applied: {
      ...appliedSummary(c),
      query_words: parsed.dishWords,
      cuisines: parsed.cuisines,
      limits_from_query: stated.read,
    },
    eta_tier_used: chosen.tier,
    restaurants,
    total_matches: sorted.length,
    match_quality: matchQuality,
    funnel: exact.funnel,
    sorted_by: parsed.cheapestFirst
      ? SORTED_BY_CHEAPEST
      : `${savedBudget === null ? "" : "within the saved budget first, then "}${
          chosen.mode === "partial" ? SORTED_BY_PARTIAL : fastestFirst ? SORTED_BY_FASTEST : SORTED_BY
        }`,
    ...wording,
  };
}

// ---------------------------------------------------------------------------
// Query words and arguments → limits and filters

/** The user's explicit dish filters, after spice words from the query are added. */
type DishFilters = {
  cuisine: string | null;
  maxPrice: number | null;
  minRating: number | null;
  minSpice: number | null;
  maxSpice: number | null;
  /** "non-veg" in the query: leave out veg dishes. */
  nonVegOnly: boolean;
};

/**
 * Words in the query only tighten: a diet word or veg_only makes the diet stricter,
 * "no X" adds an allergen. Spice words fill in min_spice / max_spice unless the
 * caller passed them, and are dropped if they contradict the caller's.
 */
function applyQueryWords(loaded: EffectiveConstraints, parsed: ParsedQuery, input: SearchInput, stated: StatedLimits) {
  const queryNotes: string[] = [...stated.notes];

  let diet = loaded.diet;
  if (parsed.diet) diet = stricterDiet(diet, parsed.diet);
  if (input.veg_only) diet = stricterDiet(diet, "veg");
  if (parsed.diet || input.veg_only) queryNotes.push(`Diet applied: ${diet}.`);

  const queryAllergens = normalizeAllergens(parsed.avoid);
  if (parsed.avoid.length > 0) {
    queryNotes.push(`From the query, also avoiding: ${[...queryAllergens.known, ...queryAllergens.unverifiable].join(", ")}.`);
  }

  if (parsed.nonVeg) queryNotes.push("From the query: only non-vegetarian dishes.");

  const spice = spiceRange(input, parsed);
  queryNotes.push(...spice.notes);

  if (parsed.unchecked.length > 0) {
    queryNotes.push(`Not checked: ${parsed.unchecked.join(", ")}. Our menu data has no such information; tell the user.`);
  }

  // Numbers read as the budget or the time are not reported as ignored.
  const used = [stated.request.max_total, stated.request.max_eta_minutes].map(String);
  const ignored = parsed.ignored.filter((n) => !used.includes(n));
  if (ignored.length > 0) {
    queryNotes.push(`Ignored in the query: ${ignored.join(", ")}. If one is a price limit, pass it as max_total.`);
  }

  const c: EffectiveConstraints = {
    ...loaded,
    diet,
    sessionAllergens: combineAllergens(loaded.sessionAllergens, queryAllergens),
    allergens: combineAllergens(loaded.allergens, queryAllergens),
  };
  const filters: DishFilters = {
    cuisine: input.cuisine ?? null,
    maxPrice: input.max_price ?? null,
    minRating: input.min_rating ?? null,
    minSpice: spice.min,
    maxSpice: spice.max,
    nonVegOnly: parsed.nonVeg,
  };
  return { c, filters, queryNotes };
}

type StatedLimits = {
  /** The input with max_total, budget_mode and max_eta_minutes filled in from the query text. */
  request: SearchInput;
  /** Which limits came from the text, for `applied.limits_from_query`. */
  read: string[];
  notes: string[];
};

/**
 * "under 300" and "in 30 minutes" in the query fill in max_total, budget_mode and
 * max_eta_minutes when the caller did not pass them. An argument always wins over
 * the text: with max_total given, the text's budget (and its mode) is not used.
 */
function readStatedLimits(input: SearchInput): StatedLimits {
  const text = input.query ?? "";
  const request: SearchInput = { ...input };
  const read: string[] = [];
  const notes: string[] = [];

  const budget = input.max_total == null ? parseBudget(text) : null;
  if (budget) {
    request.max_total = budget.maxTotal;
    read.push("max_total");
    if (input.budget_mode == null) {
      request.budget_mode = budget.mode;
      read.push("budget_mode");
    }
    notes.push(`From the query: max_total ₹${budget.maxTotal} all-in (${request.budget_mode}).`);
  }

  const eta = input.max_eta_minutes == null ? statedEtaLimit(text) : null;
  if (eta !== null) {
    request.max_eta_minutes = eta;
    read.push("max_eta_minutes");
    notes.push(`From the query: delivery within ${eta} minutes.`);
  }
  return { request, read, notes };
}

/**
 * Spice words fill in only the bounds the caller left empty, and are dropped
 * if they would contradict the other bound.
 */
function spiceRange(input: SearchInput, parsed: ParsedQuery): { min: number | null; max: number | null; notes: string[] } {
  const callerMin = input.min_spice ?? null;
  const callerMax = input.max_spice ?? null;
  let queryMin = callerMin === null ? parsed.minSpice : null;
  let queryMax = callerMax === null ? parsed.maxSpice : null;
  // "spicy" (3 or more) next to min_spice 3 or 4 agrees with it, so there is nothing to report.
  let ignored =
    (parsed.minSpice !== null && callerMin !== null && callerMin < parsed.minSpice) ||
    (parsed.maxSpice !== null && callerMax !== null && callerMax > parsed.maxSpice);

  const min = callerMin ?? queryMin;
  const max = callerMax ?? queryMax;
  if (min !== null && max !== null && min > max) {
    queryMin = null;
    queryMax = null;
    ignored = true;
  }

  const notes: string[] = [];
  if (queryMin !== null) notes.push(`From the query: spice level ${queryMin} or more.`);
  if (queryMax !== null) notes.push(`From the query: spice level ${queryMax} or less.`);
  if (ignored) notes.push("A spice word in the query was ignored: it contradicts min_spice / max_spice or another spice word.");
  return { min: callerMin ?? queryMin, max: callerMax ?? queryMax, notes };
}

/**
 * The allergens and diet this search applied that are not saved anywhere: from
 * avoid_allergens, diet or veg_only, or from the query ("no peanuts", "veg").
 * add_to_cart saves them (amendment L2); search does not, so the client must pass them on.
 */
function unsavedLimits(input: SearchInput, parsed: ParsedQuery, c: EffectiveConstraints) {
  const allergens = [...(input.avoid_allergens ?? []), ...parsed.avoid];
  const dietGiven = !!input.diet || !!input.veg_only || parsed.diet !== null;
  return {
    allergens,
    diet: dietGiven ? c.diet : null,
    // The budget and time limits (from arguments or the query) are for preview_order.
    maxTotal: c.maxTotal,
    budgetMode: c.maxTotal === null ? null : c.budgetMode,
    maxEtaMinutes: c.etaLimitFromRequest ? c.etaLimitMinutes : null,
  };
}

function describeRequest(parsed: ParsedQuery, input: SearchInput): string {
  const parts = [parsed.text && `"${parsed.text}"`, input.cuisine].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "the request";
}

// ---------------------------------------------------------------------------
// Catalogue

type CatalogRow = {
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  description: string;
  r_lat: number;
  r_lng: number;
  restaurant_rating: number;
  is_open: boolean;
  id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
};

async function loadCityCatalog(q: Queryable, city: string): Promise<CatalogRow[]> {
  return q.query<CatalogRow>(
    `SELECT r.id AS restaurant_id, r.name AS restaurant_name, r.cuisine, r.description,
            r.lat AS r_lat, r.lng AS r_lng, r.rating AS restaurant_rating, r.is_open,
            d.id, d.name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens,
            d.price, d.prep_minutes, d.rating
       FROM restaurants r JOIN dishes d ON d.restaurant_id = r.id
      WHERE r.city = $1
      ORDER BY d.id`,
    [city],
  );
}

/** A catalogue row with the numbers this user needs. */
type Candidate = CatalogRow & {
  distanceKm: number;
  etaMinutes: number;
  total: number;
  nameWords: string[];
  /** Query words matched, for ranking partial matches. */
  score: number;
};

function toCandidate(row: CatalogRow, c: EffectiveConstraints): Candidate {
  const distanceKm = haversineKm(c.location, { lat: row.r_lat, lng: row.r_lng });
  return {
    ...row,
    distanceKm,
    etaMinutes: dishEtaMinutes(row.prep_minutes, travelMinutes(distanceKm)),
    total: singleUnitTotal(row.price),
    nameWords: tokenize(row.name),
    score: 0,
  };
}

// ---------------------------------------------------------------------------
// Matching and ladders

type MatchMode = "exact" | "partial" | "any";

type RestaurantName = { id: string; name: string; city: string; is_open: boolean };

/** Every restaurant in every city (120 rows), to look up names from the query. */
async function loadRestaurantNames(q: Queryable): Promise<RestaurantName[]> {
  return q.query<RestaurantName>(`SELECT id, name, city, is_open FROM restaurants ORDER BY id`);
}

/** Names without their number: "Spice House 64" → "spice house". */
function restaurantBaseNames(restaurants: RestaurantName[]): Set<string> {
  return new Set(restaurants.map((r) => tokenize(r.name).filter((w) => !/^\p{N}+$/u.test(w)).join(" ")));
}

type NamedRestaurant = {
  id: string | null;
  name: string;
  /** True if it is in the user's city (open or closed): its dishes are the matches. */
  inCity: boolean;
  /** The other city it is in, if it is not in the user's city. */
  otherCity: string | null;
  /** Says exactly what was found: in the city, closed, in another city, or no such restaurant. */
  note: string;
};

/** Looks up each restaurant named in the query ("spice house 7") in every city. */
function findNamedRestaurants(refs: string[], restaurants: RestaurantName[], city: string): NamedRestaurant[] {
  return refs.map((ref) => {
    const r = restaurants.find((x) => tokenize(x.name).join(" ") === ref);
    if (!r) {
      const name = ref.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
      return { id: null, name, inCity: false, otherCity: null, note: `No restaurant in any city is named "${name}".` };
    }
    if (r.city !== city) {
      const note = `${r.name} is in ${r.city}, not ${city}; ordering from another city is blocked.`;
      return { id: r.id, name: r.name, inCity: false, otherCity: r.city, note };
    }
    const note = r.is_open ? `Showing dishes from ${r.name}, as asked.` : `${r.name} is closed now, so it cannot take orders.`;
    return { id: r.id, name: r.name, inCity: true, otherCity: null, note };
  });
}

/** Number of query words found in the dish name, or -1 if the dish does not match. */
function matchScore(cand: Candidate, args: StageArgs): number {
  const { parsed, named, mode } = args;
  if (mode === "any") return 0;
  // A query that names a restaurant matches only that restaurant's dishes (none if it is not in this city).
  if (args.byRestaurant && !named.has(cand.restaurant_id)) return -1;
  const restOfMenu = args.byRestaurant && mode === "partial";
  if (!restOfMenu && parsed.cuisines.length > 0 && !(parsed.cuisines as string[]).includes(cand.cuisine)) return -1;
  const hits = parsed.dishWords.filter((w) => cand.nameWords.some((n) => sameWord(w, n))).length;
  if (mode === "exact") return hits === parsed.dishWords.length ? hits : -1;
  return hits > 0 || parsed.dishWords.length === 0 || restOfMenu ? hits : -1;
}

/** The explicit filters. The "any" fallback keeps all of them except cuisine and non-veg. */
function passesFilters(cand: Candidate, f: DishFilters, mode: MatchMode): boolean {
  if (f.cuisine && mode !== "any" && cand.cuisine !== f.cuisine) return false;
  if (f.nonVegOnly && mode !== "any" && cand.veg_type === "veg") return false;
  if (f.maxPrice !== null && cand.price > f.maxPrice) return false;
  if (f.minRating !== null && cand.rating < f.minRating) return false;
  if (f.minSpice !== null && cand.spice_level < f.minSpice) return false;
  if (f.maxSpice !== null && cand.spice_level > f.maxSpice) return false;
  return true;
}

/** Budget ladder: totals ≤ X; if none and not strict, totals ≤ X + 50 (flagged). */
function applyBudget(safe: Candidate[], c: EffectiveConstraints): { rows: Candidate[]; overBudget: boolean } {
  if (c.maxTotal === null) return { rows: safe, overBudget: false };
  const max = c.maxTotal;
  const within = safe.filter((d) => d.total <= max);
  if (within.length > 0 || c.budgetMode === "strict") return { rows: within, overBudget: false };
  const flexible = safe.filter((d) => d.total <= max + FLEXIBLE_BUDGET_MARGIN_INR);
  return { rows: flexible, overBudget: flexible.length > 0 };
}

/**
 * The time tiers to try: 30, 40, 50 by default. A limit stated in this request
 * goes first, followed by the larger default tiers (amendment L14).
 */
function etaTiers(c: EffectiveConstraints): number[] {
  if (!c.etaLimitFromRequest || c.etaLimitMinutes === null) return [...ETA_TIERS_MINUTES];
  const limit = c.etaLimitMinutes;
  return [limit, ...ETA_TIERS_MINUTES.filter((t) => t > limit)];
}

/** ETA ladder: the first tier with any dish; if none, every dish (shown fastest first). */
function applyEta(rows: Candidate[], tiers: number[]): { rows: Candidate[]; tier: number | null } {
  const tier = tiers.find((t) => rows.some((d) => d.etaMinutes <= t)) ?? null;
  return { rows: tier === null ? rows : rows.filter((d) => d.etaMinutes <= tier), tier };
}

type Stage = {
  mode: MatchMode;
  funnel: Funnel;
  rows: Candidate[];
  tier: number | null;
  lastTier: number;
  overBudget: boolean;
  /** Safe, in-budget dishes arriving within 50 min. */
  within50: number;
};

type StageArgs = {
  parsed: ParsedQuery;
  /** True if the query named a restaurant; then `named` holds the ones in this city. */
  byRestaurant: boolean;
  named: Set<string>;
  filters: DishFilters;
  c: EffectiveConstraints;
  mode: MatchMode;
};

function runStage(all: Candidate[], args: StageArgs): Stage {
  const { filters, c, mode } = args;
  const matched = all
    .map((cand) => ({ ...cand, score: matchScore(cand, args) }))
    .filter((cand) => cand.score >= 0 && passesFilters(cand, filters, mode));
  const open = matched.filter((d) => d.is_open);
  const dietOk = open.filter((d) => isDishAllowedForDiet(c.diet, d));
  const allergenOk = dietOk.filter((d) => judgeDish(c, d, d.cuisine).allowed);
  const budget = applyBudget(allergenOk, c);
  const tiers = etaTiers(c);
  const lastTier = tiers[tiers.length - 1];
  const eta = applyEta(budget.rows, tiers);

  const counts: Record<FunnelStep, number> = {
    matched_query: matched.length,
    open: open.length,
    diet_ok: dietOk.length,
    allergen_ok: allergenOk.length,
    budget_ok: budget.rows.length,
    eta_ok: budget.rows.filter((d) => d.etaMinutes <= lastTier).length,
  };
  const blocked_by = (Object.keys(counts) as FunnelStep[]).find((k) => counts[k] === 0) ?? null;
  return {
    mode,
    funnel: { ...counts, blocked_by },
    rows: eta.rows,
    tier: eta.tier,
    lastTier,
    overBudget: budget.overBudget,
    within50: budget.rows.filter((d) => d.etaMinutes <= ETA_WARNING_MINUTES).length,
  };
}

type Order = { mode: MatchMode; fastestFirst: boolean; cheapestFirst: boolean; savedBudget: number | null };

function compareCandidates(a: Candidate, b: Candidate, { mode, fastestFirst, cheapestFirst, savedBudget }: Order): number {
  if (cheapestFirst && a.total !== b.total) return a.total - b.total;
  if (savedBudget !== null && a.total <= savedBudget !== b.total <= savedBudget) return a.total <= savedBudget ? -1 : 1;
  if (mode === "partial" && a.score !== b.score) return b.score - a.score;
  if (fastestFirst && a.etaMinutes !== b.etaMinutes) return a.etaMinutes - b.etaMinutes;
  if (a.rating !== b.rating) return b.rating - a.rating;
  if (a.etaMinutes !== b.etaMinutes) return a.etaMinutes - b.etaMinutes;
  if (a.total !== b.total) return a.total - b.total;
  return a.id < b.id ? -1 : 1;
}

// ---------------------------------------------------------------------------
// Output

function toSearchDish(d: Candidate, c: EffectiveConstraints): SearchDish {
  const dish: SearchDish = {
    id: d.id,
    name: d.name,
    price: d.price,
    single_unit_total: d.total,
    veg_type: d.veg_type,
    jain_friendly: d.jain_friendly,
    spice_level: d.spice_level,
    allergens: d.allergens,
    prep_minutes: d.prep_minutes,
    eta_minutes: d.etaMinutes,
    rating: d.rating,
  };
  if (c.maxTotal !== null && d.total > c.maxTotal) dish.over_requested_budget_by = d.total - c.maxTotal;
  if (c.etaLimitMinutes !== null && d.etaMinutes > c.etaLimitMinutes) dish.exceeds_user_eta_limit = true;
  return dish;
}

/** Groups sorted dishes by restaurant, keeping the order of each restaurant's best dish. */
function groupByRestaurant(sorted: Candidate[], c: EffectiveConstraints, limit: number): SearchRestaurant[] {
  const byId = new Map<string, SearchRestaurant>();
  for (const d of sorted) {
    let r = byId.get(d.restaurant_id);
    if (!r) {
      if (byId.size >= limit) continue;
      const clean = sanitizeDescription(d.description);
      r = {
        id: d.restaurant_id,
        name: d.restaurant_name,
        cuisine: d.cuisine,
        rating: d.restaurant_rating,
        is_open: d.is_open,
        distance_km: Math.round(d.distanceKm * 10) / 10,
        eta_minutes: d.etaMinutes,
        description: clean.description,
        description_flagged: clean.description_flagged,
        matching_dishes: [],
      };
      byId.set(d.restaurant_id, r);
    }
    if (r.matching_dishes.length < SEARCH_MAX_DISHES_PER_RESTAURANT) {
      r.matching_dishes.push(toSearchDish(d, c));
      r.eta_minutes = Math.min(r.eta_minutes, d.etaMinutes);
    }
  }
  return [...byId.values()];
}

// ---------------------------------------------------------------------------
// Validation

function invalid(message: string): DomainError {
  return new DomainError("INVALID_INPUT", message, "Fix the argument and call again.");
}

function checkNumber(value: unknown, name: string, min: number, max: number, integer: boolean): void {
  if (value == null) return;
  const ok = typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
  if (!ok || (integer && !Number.isInteger(value))) {
    throw invalid(`${name} must be ${integer ? "a whole number" : "a number"} from ${min} to ${max}.`);
  }
}

function validateSearchInput(input: SearchInput): void {
  if (input.query != null && (typeof input.query !== "string" || input.query.length > MAX_QUERY_LENGTH)) {
    throw invalid(`query must be text of at most ${MAX_QUERY_LENGTH} characters.`);
  }
  if (input.cuisine != null && !(CUISINES as readonly string[]).includes(input.cuisine)) {
    throw invalid(`cuisine must be one of: ${CUISINES.join(", ")}.`);
  }
  if (input.veg_only != null && typeof input.veg_only !== "boolean") throw invalid("veg_only must be true or false.");
  checkNumber(input.max_price, "max_price", 1, 100000, true);
  checkNumber(input.min_rating, "min_rating", 0, 5, false);
  checkNumber(input.min_spice, "min_spice", 0, 5, true);
  checkNumber(input.max_spice, "max_spice", 0, 5, true);
  checkNumber(input.limit, "limit", 1, 1000, true);
  if (input.min_spice != null && input.max_spice != null && input.min_spice > input.max_spice) {
    throw invalid("min_spice cannot be above max_spice.");
  }
}
