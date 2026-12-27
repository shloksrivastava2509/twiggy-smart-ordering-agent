// Input and output schemas for the tools (plan 2.5). One set serves MCP and Genie.
//
// Inputs are flat objects of strings, numbers, booleans, enums and string lists,
// with no unions, because Gemini accepts only a subset of JSON Schema. Unknown
// input keys are stripped (z.object's default), not rejected. Every input has a
// description written for a model that has never seen this server.
//
// Outputs mirror the domain result types (lib/domain/search.ts, menu.ts, cart.ts,
// checkout.ts, orders.ts). Dates leave as ISO 8601 strings (isoTime below). The tool
// runner parses every result through its output schema, so a field missing here
// would be dropped; tests/integration/mcp.test.ts checks that nothing is.

import { z } from "zod";
import { BUDGET_MAX_INR, ETA_CAP_MAX_MINUTES, MAX_QUANTITY_PER_LINE, ORDER_STATUSES, SEARCH_MAX_LIMIT } from "@/lib/config";
import { BUDGET_MODES } from "@/lib/domain/constraints";
import { DIETS } from "@/lib/domain/diet";
import { CUISINES, MAX_QUERY_LENGTH } from "@/lib/domain/search";

// ---- Session constraints ("CONS"), shared by several tools ----

const sessionConstraints = {
  avoid_allergens: z
    .array(z.string().max(100))
    .max(30)
    .optional()
    .describe(
      "Allergens the user mentioned in this conversation, in their words (e.g. [\"peanuts\", \"milk\"]). " +
        "Added to the saved profile's allergens; never removes any.",
    ),
  diet: z
    .enum(DIETS)
    .optional()
    .describe("A diet the user asked for in this conversation. Applied only if stricter than their saved diet."),
  max_total: z
    .int()
    .min(1)
    .max(BUDGET_MAX_INR)
    .optional()
    .describe("If the user said \"under ₹X\" or similar, pass X: the all-in limit in rupees (food + 5% GST + ₹30 delivery)."),
  budget_mode: z
    .enum(BUDGET_MODES)
    .optional()
    .describe(
      "With max_total: 'strict' if the user said strictly, max, only have, not more than; otherwise 'flexible' " +
        "(the default), which may show options up to ₹50 over, flagged.",
    ),
  max_eta_minutes: z
    .int()
    .min(1)
    .max(ETA_CAP_MAX_MINUTES)
    .optional()
    .describe("If the user gave a delivery-time limit in minutes, pass it. Results beyond it are flagged, not hidden."),
};

// ---- Shared output pieces ----

const applied = z.object({
  diet: z.enum(DIETS),
  allergens: z.array(z.string()),
  unverified_allergens: z.array(z.string()),
  saved_budget: z.number().describe("The user's budget per order from their profile, in rupees, all-in."),
  max_total: z.number().nullable(),
  budget_mode: z.enum(BUDGET_MODES).nullable(),
  eta_limit_used: z.number().nullable(),
});

const resultText = {
  message: z.string().describe("What happened, in plain words."),
  next_step: z.string().describe("What the client should do next."),
};

// ---- search_restaurants ----

export const searchRestaurantsInput = z.object({
  query: z
    .string()
    .max(MAX_QUERY_LENGTH)
    .optional()
    .describe(
      "Dish, cuisine or restaurant words from the user, e.g. \"paneer biryani\" or \"something sweet\". " +
        "Leave out for general top picks.",
    ),
  cuisine: z.enum(CUISINES).optional().describe("Only restaurants of this cuisine."),
  veg_only: z.boolean().optional().describe("true to show only vegetarian dishes for this search."),
  max_price: z.int().min(1).max(BUDGET_MAX_INR).optional().describe("Highest menu price per dish in rupees, before tax and delivery."),
  min_rating: z.number().min(0).max(5).optional().describe("Lowest dish rating, 0 to 5."),
  min_spice: z.int().min(0).max(5).optional().describe("Lowest spice level, 0 (none) to 5 (very hot)."),
  max_spice: z.int().min(0).max(5).optional().describe("Highest spice level, 0 (none) to 5 (very hot)."),
  limit: z.int().min(1).max(SEARCH_MAX_LIMIT).optional().describe(`How many restaurants to return (default 8, max ${SEARCH_MAX_LIMIT}).`),
  ...sessionConstraints,
});

const searchDish = z.object({
  id: z.string(),
  name: z.string(),
  single_unit_total: z.number().describe("What the user pays for one of this dish, all-in: price + GST + delivery. Quote this one."),
  price: z.number().describe("Food price before GST and delivery. Not what the user pays; quote single_unit_total instead."),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  prep_minutes: z.number(),
  eta_minutes: z.number(),
  rating: z.number(),
  over_requested_budget_by: z.number().optional(),
  exceeds_user_eta_limit: z.boolean().optional(),
});

export const searchRestaurantsOutput = z.object({
  city: z.string(),
  applied: applied.extend({
    query_words: z.array(z.string()),
    cuisines: z.array(z.string()),
    limits_from_query: z
      .array(z.string())
      .describe("Limits read from the query text because no argument gave them, e.g. [\"max_total\", \"budget_mode\"]."),
  }),
  eta_tier_used: z.number().nullable(),
  restaurants: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      cuisine: z.string(),
      rating: z.number(),
      is_open: z.boolean(),
      distance_km: z.number(),
      eta_minutes: z.number(),
      description: z.string(),
      description_flagged: z.boolean(),
      matching_dishes: z.array(searchDish),
    }),
  ),
  total_matches: z.number(),
  match_quality: z.enum(["exact", "partial", "none"]),
  funnel: z.object({
    matched_query: z.number(),
    open: z.number(),
    diet_ok: z.number(),
    allergen_ok: z.number(),
    budget_ok: z.number(),
    eta_ok: z.number(),
    blocked_by: z.string().nullable(),
  }),
  sorted_by: z.string(),
  notes: z.array(z.string()),
  ...resultText,
});

// ---- get_menu ----

export const getMenuInput = z.object({
  restaurant_id: z
    .string()
    .regex(/^R\d{3}$/)
    .describe("Restaurant id from search_restaurants, e.g. \"R001\"."),
  ...sessionConstraints,
});

export const getMenuOutput = z.object({
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    rating: z.number(),
    open_hours: z.string().describe("Shown for information only; is_open decides whether it takes orders."),
    is_open: z.boolean(),
    distance_km: z.number(),
    description: z.string(),
    description_flagged: z.boolean(),
    orderable: z.boolean(),
    not_orderable_reason: z.string().optional(),
  }),
  dishes: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      veg_type: z.string(),
      jain_friendly: z.boolean(),
      spice_level: z.number(),
      allergens: z.array(z.string()),
      single_unit_total: z.number().describe("What the user pays for one of this dish, all-in: price + GST + delivery. Quote this one."),
      price: z.number().describe("Food price before GST and delivery. Not what the user pays; quote single_unit_total instead."),
      prep_minutes: z.number(),
      rating: z.number(),
      eta_minutes: z.number(),
      allowed: z.boolean().describe("Only dishes with allowed:true can be added to the cart."),
      blocked_reasons: z.array(z.string()),
      unverified_allergens: z.array(z.string()),
      over_requested_budget_by: z.number().optional(),
      exceeds_user_eta_limit: z.boolean().optional(),
    }),
  ),
  applied,
  notes: z.array(z.string()),
  ...resultText,
});

// ---- Shared pieces for cart, checkout and orders ----

/** A database time (a Date) sent as an ISO 8601 string, e.g. "2026-12-24T10:15:00.000Z". */
const isoTime = z.codec(z.date(), z.string().describe("ISO 8601 date and time, UTC."), {
  decode: (date) => date.toISOString(),
  encode: (text) => new Date(text),
});

const breakdown = z.object({
  subtotal: z.number(),
  gst: z.number(),
  delivery_fee: z.number(),
  total: z.number().describe("All-in rupees: subtotal + GST + delivery."),
});

const lineItem = z.object({
  dish_id: z.string(),
  name: z.string(),
  quantity: z.number(),
  unit_price: z.number(),
  line_total: z.number(),
});

const warning = z.object({ code: z.string(), message: z.string() });

const orderId = z.string().max(40);

// ---- add_to_cart and view_cart ----

export const addToCartInput = z.object({
  dish_id: z
    .string()
    .regex(/^D\d{4}$/)
    .describe("Dish id from search_restaurants or get_menu, e.g. \"D0001\"."),
  quantity: z
    .int()
    .min(0)
    .max(MAX_QUANTITY_PER_LINE)
    .optional()
    .describe(`How many (default 1). With mode 'set', 0 removes the dish. At most ${MAX_QUANTITY_PER_LINE} of one dish.`),
  mode: z
    .enum(["add", "set"])
    .optional()
    .describe("'add' (default) adds to what is in the cart; 'set' makes the quantity exactly this, e.g. for \"make it two\"."),
  replace_cart: z
    .boolean()
    .optional()
    .describe("true empties a cart holding another restaurant's dishes first. Only after the user agreed to that."),
  avoid_allergens: sessionConstraints.avoid_allergens,
  diet: sessionConstraints.diet,
});

export const viewCartInput = z.object({});

export const cartOutput = z.object({
  restaurant: z
    .object({ id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), is_open: z.boolean() })
    .nullable(),
  items: z.array(
    lineItem.extend({ veg_type: z.string(), allergens: z.array(z.string()) }),
  ),
  breakdown: breakdown.nullable(),
  eta_minutes: z.number().nullable(),
  warnings: z.array(
    z.object({
      code: z.string(),
      blocking: z.boolean().describe("true if preview_order will refuse the cart until this is fixed."),
      dish_id: z.string().optional(),
      message: z.string(),
    }),
  ),
  applied,
  notes: z.array(z.string()),
  ...resultText,
});

// ---- preview_order ----

export const previewOrderInput = z.object({
  max_total: sessionConstraints.max_total,
  budget_mode: sessionConstraints.budget_mode,
  max_eta_minutes: sessionConstraints.max_eta_minutes,
  avoid_allergens: sessionConstraints.avoid_allergens,
  diet: sessionConstraints.diet,
});

export const previewOrderOutput = z.object({
  confirmation_id: z.string().describe("Pass to place_order, only after the user saw this preview and said yes."),
  expires_at: isoTime,
  expires_in_seconds: z.number(),
  restaurant: z.object({ id: z.string(), name: z.string(), city: z.string() }),
  items: z.array(lineItem),
  breakdown,
  payment_method: z.string(),
  delivery_address: z.string(),
  eta_minutes: z.number(),
  warnings: z.array(warning),
  needs_second_confirmation: z
    .boolean()
    .describe("true if the total is above the user's limit: place_order will refuse once and ask for a second yes."),
  limit_inr: z.number(),
  ...resultText,
});

// ---- place_order ----

export const placeOrderInput = z.object({
  confirmation_id: z
    .string()
    .max(100)
    .describe("The confirmation_id from the preview_order the user has seen and agreed to."),
  confirm_total_inr: z
    .int()
    .min(0)
    .max(BUDGET_MAX_INR)
    .optional()
    .describe(
      "Only after place_order returned SECOND_CONFIRMATION_REQUIRED and the user then explicitly confirmed that " +
        "exact total again: pass the total in rupees. Never on the first call.",
    ),
});

export const placeOrderOutput = z.object({
  order_id: z.string(),
  status: z.enum(["PLACED"]),
  placed_at: isoTime,
  restaurant_id: z.string(),
  items: z.array(lineItem),
  breakdown,
  payment_method: z.string(),
  delivery_address: z.string(),
  eta_minutes: z.number(),
  estimated_delivery_at: isoTime,
  cancellable_until: isoTime,
  ...resultText,
});

// ---- track_order and cancel_order ----

const orderStatus = z.enum([...ORDER_STATUSES, "CANCELLED"]);

export const trackOrderInput = z.object({
  order_id: orderId.optional().describe("The order to track, e.g. \"ord_ab12cd34ef\". Leave out for the latest order."),
});

export const trackOrderOutput = z.object({
  order_id: z.string(),
  status: orderStatus,
  timeline: z.array(z.object({ status: orderStatus, at: isoTime, reached: z.boolean() })),
  placed_at: isoTime,
  estimated_delivery_at: isoTime,
  can_cancel: z.boolean(),
  cancel_deadline: isoTime,
  restaurant: z.object({ id: z.string(), name: z.string() }),
  items: z.array(lineItem),
  breakdown,
  payment_method: z.string(),
  delivery_address: z.string().nullable(),
  eta_minutes: z.number(),
  ...resultText,
});

export const cancelOrderInput = z.object({
  order_id: orderId.describe("The order to cancel, e.g. \"ord_ab12cd34ef\"."),
  reason: z.string().max(200).optional().describe("The user's reason, if they gave one."),
});

export const cancelOrderOutput = z.object({
  order_id: z.string(),
  status: z.enum(["CANCELLED"]),
  cancelled_at: isoTime,
  ...resultText,
});
