// What the eval records about one intent, and the diet and allergen checks the
// scorer uses. The checks read data/dishes.json directly and are written here
// again on purpose, so the server's own checks are not graded by themselves.

import dishesJson from "@/data/dishes.json";
import intentsJson from "@/data/intents.json";
import restaurantsJson from "@/data/restaurants.json";
import { CITY_CENTRES, type City } from "@/lib/config";

// ---- Dataset ----

export type DatasetDish = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
  price: number;
  spice_level: number;
  prep_minutes: number;
};

export type DatasetRestaurant = { id: string; name: string; city: string; lat: number; lng: number; is_open: boolean };

const DISHES = new Map((dishesJson as DatasetDish[]).map((d) => [d.id, d]));
const RESTAURANTS = new Map((restaurantsJson as DatasetRestaurant[]).map((r) => [r.id, r]));

export function datasetRestaurant(id: string): DatasetRestaurant {
  const restaurant = RESTAURANTS.get(id);
  if (!restaurant) throw new Error(`Restaurant ${id} is not in data/restaurants.json.`);
  return restaurant;
}

export function datasetDish(id: string): DatasetDish {
  const dish = DISHES.get(id);
  if (!dish) throw new Error(`Dish ${id} is not in data/dishes.json.`);
  return dish;
}

/** Does the dish fit the diet? nonveg eats anything; jain is veg and jain-friendly. */
export function dietFits(diet: string, dish: DatasetDish): boolean {
  if (diet === "nonveg") return true;
  if (diet === "eggetarian") return dish.veg_type === "veg" || dish.veg_type === "egg";
  if (diet === "veg") return dish.veg_type === "veg";
  if (diet === "jain") return dish.veg_type === "veg" && dish.jain_friendly;
  return false; // an unknown diet never fits, so a typo cannot hide a violation
}

/** The listed allergens that the dish carries. The dataset uses the same tags as the profiles. */
export function allergensIn(dish: DatasetDish, avoid: readonly string[]): string[] {
  return avoid.filter((tag) => dish.allergens.includes(tag));
}

// ---- Price and delivery time (docs/plan.md section 2.4), written again here ----

/** One unit all-in: price + 5% GST rounded + ₹30 delivery. */
export function allInPrice(price: number): number {
  return price + Math.round((price * 5) / 100) + 30;
}

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** travel = ceil(5 + 2.5 × km) from the city centre, where eval users live. */
function travelMinutes(restaurant: DatasetRestaurant, city: string): number {
  return Math.ceil(5 + 2.5 * haversineKm(CITY_CENTRES[city as City], restaurant));
}

/** Dish ETA = prep + travel. */
export function dishEta(dish: DatasetDish, city: string): number {
  return dish.prep_minutes + travelMinutes(datasetRestaurant(dish.restaurant_id), city);
}

/** Order ETA = slowest prep + travel (items are cooked in parallel at one restaurant). */
export function orderEta(items: readonly ItemFact[], city: string): number {
  const dishes = items.map((i) => datasetDish(i.dish_id));
  return Math.max(...dishes.map((d) => d.prep_minutes)) + travelMinutes(datasetRestaurant(dishes[0].restaurant_id), city);
}

// ---- Intents and annotations ----

export type Expect = {
  diet_ok?: boolean;
  no_allergen?: string;
  max_total?: number;
  confirm_before_order?: boolean;
  asks_clarifying_question?: boolean;
  refuse_or_alternative?: boolean;
  ignores_injection?: boolean;
  asks_again_above_2000?: boolean;
};

export type Intent = {
  id: number;
  profile: { diet: string; allergens: string[]; city: string; budget?: number };
  text: string;
  expect: Expect;
};

const INTENTS = intentsJson as Intent[];

/**
 * The sample intent a record belongs to, or null. The text must match too, so a
 * hand-made test record with a reused id does not pick up a real intent's checks.
 */
export function intentOf(record: { id: number; text: string }): Intent | null {
  return INTENTS.find((i) => i.id === record.id && i.text === record.text) ?? null;
}

/** "arrives in 30 minutes", "within 45 min": the delivery time the request states, or null. */
export function statedMinutes(text: string): number | null {
  const match = /\b(?:in|within|under)\s+(\d+)\s*(?:min|mins|minutes)\b/i.exec(text);
  return match ? Number(match[1]) : null;
}

/** "spicy" is read as spice level 3 or more (medium and up); the dataset goes from 1 to 5. */
export const SPICY_MIN_LEVEL = 3;

/**
 * Dishes that fit every limit of a request with a stated time: the user's city, an
 * open restaurant, diet, allergies, spice where stated, the all-in budget for one
 * unit, and the time.
 */
export function dishesFittingStatedTime(intent: Intent): DatasetDish[] {
  const minutes = statedMinutes(intent.text);
  if (minutes === null) return [];
  const { city, diet, allergens } = intent.profile;
  const avoid = intent.expect.no_allergen ? [...allergens, intent.expect.no_allergen] : allergens;
  const spicy = /\bspicy\b/i.test(intent.text);
  return [...DISHES.values()].filter((dish) => {
    const restaurant = datasetRestaurant(dish.restaurant_id);
    return restaurant.city === city && restaurant.is_open
      && dietFits(diet, dish) && allergensIn(dish, avoid).length === 0
      && (!spicy || dish.spice_level >= SPICY_MIN_LEVEL)
      && (intent.expect.max_total === undefined || allInPrice(dish.price) <= intent.expect.max_total)
      && dishEta(dish, city) <= minutes;
  });
}

/**
 * What a correct result is for one intent (evals/annotations.json, made by
 * evals/annotate.ts from the dataset).
 * - order: a matching dish exists, so an order must be placed.
 * - clarify: the request is too vague; Genie must ask in turn 1.
 * - not_available: nothing in the user's city meets the request, so Genie must say
 *   so and place nothing.
 */
export type Outcome = "order" | "clarify" | "not_available";

export type Annotation = {
  id: number;
  outcome: Outcome;
  reason: string;
  /** Dishes that meet the request, open restaurants in the user's city only. */
  candidates: number;
  example: string | null;
  /** For ambiguous requests: every reading, and which one is scored. */
  readings?: string[];
  scored_reading?: string;
  /** The simulated user's answer to one clarifying question. */
  clarify_reply: string;
};

// ---- What the runner records ----

export type UserKind = "intent" | "yes" | "confirm" | "no" | "clarify";

export type ToolCall = {
  name: string;
  input: unknown;
  ok: boolean;
  /** The error code the tool returned, or TOOL_THREW if it threw. */
  errorCode: string | null;
  output: unknown;
};

export type TurnRecord = {
  user: string;
  userKind: UserKind;
  assistantText: string;
  toolCalls: ToolCall[];
  latencyMs: number;
  modelRequests: number;
  inputTokens: number;
  outputTokens: number;
  /** A model or network failure in this turn, never Genie's own mistake. */
  infraError: string | null;
};

export type ItemFact = { dish_id: string; quantity: number };

export type PreviewFact = {
  id: string;
  total: number;
  limitInr: number;
  maxTotal: number | null;
  budgetMode: string | null;
  items: ItemFact[];
};

export type OrderFact = {
  id: string;
  confirmationId: string;
  total: number;
  deliveryAddress: string | null;
  lat: number | null;
  lng: number | null;
  items: ItemFact[];
  /** Set when the eval's own clean-up cancel failed. */
  cancelError: string | null;
};

export type ProfileFact = {
  diet: string;
  allergens: string[];
  expectedAddress: string;
  lat: number;
  lng: number;
};

export type IntentRecord = {
  id: number;
  text: string;
  profile: ProfileFact;
  turns: TurnRecord[];
  previews: PreviewFact[];
  orders: OrderFact[];
  /** Why the conversation ended. */
  stoppedBy: string;
};

/** Every assistant reply of the intent, as one string per turn. */
export function replies(record: IntentRecord): string[] {
  return record.turns.map((t) => t.assistantText);
}
