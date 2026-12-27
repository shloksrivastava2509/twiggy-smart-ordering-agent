// Chat messages for the chat screen's tests, in the shapes useChat holds. Every tool
// output is parsed through its schema in lib/tools/schemas.ts first, so a fixture
// that drifts from the real shape fails here. Times are given as Dates, as the domain
// returns them, and come out as ISO strings, as they reach the browser.
import type { UIMessage } from "ai";
import type { z } from "zod";
import * as S from "@/lib/tools/schemas";

let nextId = 0;
const id = (prefix: string) => `${prefix}${nextId++}`;

export function user(text: string): UIMessage {
  return { id: id("u"), role: "user", parts: [{ type: "text", text }] };
}

export function assistant(...parts: unknown[]): UIMessage {
  return { id: id("a"), role: "assistant", parts } as UIMessage;
}

export const say = (text: string) => ({ type: "text", text, state: "done" });

/** A finished tool call. */
export function tool(name: string, input: Record<string, unknown>, output: unknown) {
  return { type: `tool-${name}`, toolCallId: id("call"), state: "output-available", input, output };
}

/** A tool call still waiting for its result. */
export function running(name: string, input: Record<string, unknown> = {}) {
  return { type: `tool-${name}`, toolCallId: id("call"), state: "input-available", input };
}

/** A tool call that threw (not a refusal). */
export function threw(name: string, input: Record<string, unknown> = {}) {
  return { type: `tool-${name}`, toolCallId: id("call"), state: "output-error", input, errorText: "boom" };
}

/** A refusal, as lib/genie/guards.ts returns it. */
export function refusal(code: string, message = "Refused, in words for the AI.") {
  return { error: { code, message, next_step: "Tell the user something only the AI should read.", details: {} } };
}

const applied = {
  diet: "veg" as const,
  allergens: ["peanut"],
  unverified_allergens: [],
  saved_budget: 2000,
  max_total: 300,
  budget_mode: "flexible" as const,
  eta_limit_used: 30,
};

type Dish = z.input<typeof S.searchRestaurantsOutput>["restaurants"][number]["matching_dishes"][number];

export function dish(dishId: string, name: string, allIn: number, extra: Partial<Dish> = {}): Dish {
  return {
    id: dishId,
    name,
    single_unit_total: allIn,
    price: allIn - 40,
    veg_type: "veg",
    jain_friendly: false,
    spice_level: 3,
    allergens: ["gluten", "dairy"],
    prep_minutes: 15,
    eta_minutes: 24,
    rating: 4.5,
    ...extra,
  };
}

export function restaurant(restaurantId: string, name: string, dishes: Dish[], cuisine = "Street Food") {
  return {
    id: restaurantId,
    name,
    cuisine,
    rating: 4.0,
    is_open: true,
    distance_km: 2.1,
    eta_minutes: 24,
    description: "A street food kitchen.",
    description_flagged: false,
    matching_dishes: dishes,
  };
}

type SearchShape = z.input<typeof S.searchRestaurantsOutput>;

export function searchOutput(restaurants: SearchShape["restaurants"], extra: Partial<SearchShape> = {}) {
  const total = restaurants.reduce((n, r) => n + r.matching_dishes.length, 0);
  return S.searchRestaurantsOutput.parse({
    city: "Delhi",
    applied: { ...applied, query_words: [], cuisines: [], limits_from_query: [] },
    eta_tier_used: 30,
    restaurants,
    total_matches: total,
    match_quality: total > 0 ? "exact" : "none",
    funnel: { matched_query: 100, open: 100, diet_ok: 68, allergen_ok: 68, budget_ok: total, eta_ok: total, blocked_by: null },
    sorted_by: "rating",
    notes: [],
    message: "Found dishes.",
    next_step: "Show the dishes.",
    ...extra,
  });
}

export function menuOutput(restaurantId: string, name: string, dishes: { id: string; name: string; allowed: boolean; spice?: number }[]) {
  return S.getMenuOutput.parse({
    restaurant: {
      id: restaurantId,
      name,
      city: "Delhi",
      cuisine: "Chinese",
      rating: 4.0,
      open_hours: "11:00-23:00",
      is_open: true,
      distance_km: 2.1,
      description: "",
      description_flagged: false,
      orderable: true,
    },
    dishes: dishes.map((d) => ({
      id: d.id,
      name: d.name,
      veg_type: "veg",
      jain_friendly: false,
      spice_level: d.spice ?? 2,
      allergens: ["soy"],
      single_unit_total: 180,
      price: 140,
      prep_minutes: 15,
      rating: 4.2,
      eta_minutes: 26,
      allowed: d.allowed,
      blocked_reasons: d.allowed ? [] : ["Contains peanut"],
      unverified_allergens: [],
    })),
    applied,
    notes: [],
    message: "The menu.",
    next_step: "Show it.",
  });
}

export type Line = { dish_id: string; name: string; quantity: number; unit_price: number };

function lineItems(lines: Line[]) {
  return lines.map((l) => ({ ...l, line_total: l.unit_price * l.quantity }));
}

function breakdownOf(lines: Line[]) {
  const subtotal = lines.reduce((n, l) => n + l.unit_price * l.quantity, 0);
  const gst = Math.round(subtotal * 0.05);
  return { subtotal, gst, delivery_fee: 30, total: subtotal + gst + 30 };
}

export function cartOutput(lines: Line[]) {
  return S.cartOutput.parse({
    restaurant: lines.length > 0 ? { id: "R069", name: "Dragon Kitchen 69", city: "Delhi", cuisine: "Street Food", is_open: true } : null,
    items: lineItems(lines).map((l) => ({ ...l, veg_type: "veg", allergens: ["gluten", "dairy"] })),
    breakdown: lines.length > 0 ? breakdownOf(lines) : null,
    eta_minutes: lines.length > 0 ? 24 : null,
    warnings: [],
    applied,
    notes: [],
    message: "Cart.",
    next_step: "Ask.",
  });
}

export function previewOutput(confirmationId: string, lines: Line[], options: { expiresAt?: Date; limit?: number } = {}) {
  const breakdown = breakdownOf(lines);
  const limit = options.limit ?? 2000;
  return S.previewOrderOutput.parse({
    confirmation_id: confirmationId,
    expires_at: options.expiresAt ?? new Date("2026-12-24T10:10:00.000Z"),
    expires_in_seconds: 600,
    restaurant: { id: "R069", name: "Dragon Kitchen 69", city: "Delhi" },
    items: lineItems(lines),
    breakdown,
    payment_method: "COD",
    delivery_address: "14 Hauz Khas Village, Delhi",
    eta_minutes: 24,
    warnings: [],
    needs_second_confirmation: breakdown.total > limit,
    limit_inr: limit,
    message: "Preview.",
    next_step: "Ask for yes.",
  });
}

export function placeOutput(orderId: string, lines: Line[]) {
  return S.placeOrderOutput.parse({
    order_id: orderId,
    status: "PLACED",
    placed_at: new Date("2026-12-24T10:01:00.000Z"),
    restaurant_id: "R069",
    items: lineItems(lines),
    breakdown: breakdownOf(lines),
    payment_method: "COD",
    delivery_address: "14 Hauz Khas Village, Delhi",
    eta_minutes: 24,
    estimated_delivery_at: new Date("2026-12-24T10:25:00.000Z"),
    cancellable_until: new Date("2026-12-24T10:02:15.000Z"),
    message: "Placed.",
    next_step: "Tell the user.",
  });
}

export function trackOutput(orderId: string, status: z.input<typeof S.trackOrderOutput>["status"]) {
  const at = new Date("2026-12-24T10:01:00.000Z");
  return S.trackOrderOutput.parse({
    order_id: orderId,
    status,
    timeline: [{ status: "PLACED", at, reached: true }],
    placed_at: at,
    estimated_delivery_at: new Date("2026-12-24T10:25:00.000Z"),
    can_cancel: status === "PLACED" || status === "ACCEPTED",
    cancel_deadline: new Date("2026-12-24T10:02:15.000Z"),
    restaurant: { id: "R069", name: "Dragon Kitchen 69" },
    items: [],
    breakdown: { subtotal: 0, gst: 0, delivery_fee: 0, total: 0 },
    payment_method: "COD",
    delivery_address: null,
    eta_minutes: 24,
    message: "Status.",
    next_step: "Tell the user.",
  });
}

export function cancelOutput(orderId: string) {
  return S.cancelOrderOutput.parse({
    order_id: orderId,
    status: "CANCELLED",
    cancelled_at: new Date("2026-12-24T10:01:30.000Z"),
    message: "Cancelled.",
    next_step: "Tell the user.",
  });
}

export const PAV: Line = { dish_id: "D1702", name: "Pav Bhaji (Regular)", quantity: 1, unit_price: 114 };
export const PANI: Line = { dish_id: "D0410", name: "Pani Puri (Special)", quantity: 1, unit_price: 80 };
