// add_to_cart, view_cart and clearing the cart (docs/plan.md section 2.5 items 3-4).
//
// Every change runs in one transaction that locks the user's carts row first, so
// two changes (or a change and a place_order) never interleave. Each item change
// bumps carts.version, which invalidates any earlier confirmation id.
// Chat-stated allergens and diet are saved on the cart (amendment L2), even when
// the add itself is refused.

import { MAX_QUANTITY_PER_LINE } from "@/lib/config";
import type { Queryable } from "@/lib/db/client";
import { allergenLabel } from "./allergens";
import {
  appliedSummary,
  isUserId,
  judgeDish,
  loadConstraints,
  unknownUser,
  validateRequestConstraints,
  type EffectiveConstraints,
} from "./constraints";
import { unwrap, type Ctx, type Outcome } from "./context";
import { dietBlockReason, type Diet } from "./diet";
import { DomainError, type ErrorCode } from "./errors";
import { cartEtaMinutes, haversineKm, travelMinutes } from "./eta";
import { priceBreakdown, type PriceBreakdown } from "./pricing";

export const CART_UPDATED_MESSAGE =
  "Cart updated. Any earlier confirmation id is now invalid; call preview_order before placing.";
const REMOVE_HOW = "add_to_cart with that dish_id, mode 'set' and quantity 0";

// ---------------------------------------------------------------------------
// Reading the cart

export type CartRow = {
  restaurant_id: string | null;
  version: number;
  extra_allergens: string[];
  extra_diet: Diet | null;
};

/**
 * Locks the user's carts row for this transaction. Creates the row if it is
 * missing, so FOR UPDATE always has something to lock.
 */
export async function lockCart(q: Queryable, userId: string): Promise<CartRow> {
  if (!isUserId(userId)) throw unknownUser();
  await q.query(`INSERT INTO carts (user_id) SELECT id FROM users WHERE id = $1 ON CONFLICT (user_id) DO NOTHING`, [userId]);
  const [cart] = await q.query<CartRow>(
    `SELECT restaurant_id, version, extra_allergens, extra_diet FROM carts WHERE user_id = $1 FOR UPDATE`,
    [userId],
  );
  if (!cart) throw unknownUser();
  return cart;
}

export type CartItem = {
  dish_id: string;
  quantity: number;
  name: string;
  price: number;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
  prep_minutes: number;
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  cuisine: string;
  is_open: boolean;
  lat: number;
  lng: number;
};

/** The cart's lines with current dish and restaurant data (prices are always current). */
export async function loadCartItems(q: Queryable, userId: string): Promise<CartItem[]> {
  return q.query<CartItem>(
    `SELECT ci.dish_id, ci.quantity, d.name, d.price, d.veg_type, d.jain_friendly, d.allergens, d.prep_minutes,
            r.id AS restaurant_id, r.name AS restaurant_name, r.city, r.cuisine, r.is_open, r.lat, r.lng
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       JOIN restaurants r ON r.id = d.restaurant_id
      WHERE ci.user_id = $1
      ORDER BY ci.dish_id`,
    [userId],
  );
}

export function cartBreakdown(items: CartItem[]): PriceBreakdown {
  return priceBreakdown(items.map((i) => ({ unitPrice: i.price, quantity: i.quantity })));
}

export function cartEta(items: CartItem[], c: EffectiveConstraints): number | null {
  if (items.length === 0) return null;
  const travel = travelMinutes(haversineKm(c.location, { lat: items[0].lat, lng: items[0].lng }));
  return cartEtaMinutes(items.map((i) => i.prep_minutes), travel);
}

// ---------------------------------------------------------------------------
// Checking the cart against the user's limits

export type CartIssue = {
  code: ErrorCode | "UNVERIFIED_ALLERGEN";
  /** Blocking issues stop preview_order and place_order. */
  blocking: boolean;
  dish_id?: string;
  message: string;
};

/** Order in which blocking issues are reported when several apply. */
const BLOCKING_ORDER: ErrorCode[] = [
  "ALLERGEN_CONFLICT", "UNVERIFIABLE_ALLERGEN_RISK", "DIET_CONFLICT", "OTHER_CITY", "RESTAURANT_CLOSED",
];

/** Problems with one dish for this user: allergens, diet, restaurant city and open state. */
export function dishIssues(c: EffectiveConstraints, item: Omit<CartItem, "dish_id" | "quantity"> & { dish_id: string }): CartIssue[] {
  const issues: CartIssue[] = [];
  const verdict = judgeDish(c, item, item.cuisine);
  const at = { blocking: true, dish_id: item.dish_id };
  for (const { allergen, source } of verdict.conflicts) {
    const where = source === "profile" ? "your profile" : "stated in chat";
    issues.push({ ...at, code: "ALLERGEN_CONFLICT", message: `${item.name} contains ${allergenLabel(allergen)} (${where}).` });
  }
  if (verdict.fishRisk) {
    issues.push({ ...at, code: "UNVERIFIABLE_ALLERGEN_RISK", message: `${item.name} may contain fish (fish dish or seafood kitchen).` });
  }
  const dietReason = dietBlockReason(c.diet, item);
  if (dietReason) issues.push({ ...at, code: "DIET_CONFLICT", message: `${item.name}: ${dietReason} (diet ${c.diet}).` });
  if (item.city !== c.city) {
    issues.push({ ...at, code: "OTHER_CITY", message: `${item.name} is from ${item.restaurant_name} in ${item.city}; the user is in ${c.city}.` });
  }
  if (!item.is_open) {
    issues.push({ ...at, code: "RESTAURANT_CLOSED", message: `${item.restaurant_name} is closed now.` });
  }
  return issues;
}

/** Issues for the whole cart, including a non-blocking warning for allergens the data cannot check. */
export function cartIssues(c: EffectiveConstraints, items: CartItem[]): CartIssue[] {
  const issues = items.flatMap((item) => dishIssues(c, item));
  if (items.length > 0 && c.allergens.unverifiable.length > 0) {
    issues.push({
      code: "UNVERIFIED_ALLERGEN",
      blocking: false,
      message: `Our data cannot check for ${c.allergens.unverifiable.join(", ")}; confirm with the restaurant.`,
    });
  }
  return issues;
}

/** Without this, a model may offer to "remove egg from your allergies" to make a dish orderable. */
const KEEP_LIMITS = "Never suggest removing an allergy or loosening the diet.";

/** What to tell the client for each blocking code found in a cart at preview or place time. */
const CART_FIX: Record<string, string> = {
  ALLERGEN_CONFLICT: `Tell the user which dish contains their allergen and do not order it. Remove that dish (${REMOVE_HOW}) and offer a safe one. ${KEEP_LIMITS}`,
  UNVERIFIABLE_ALLERGEN_RISK: `Tell the user this dish may contain fish, which they avoid. Remove that dish (${REMOVE_HOW}) and offer a safe one. ${KEEP_LIMITS}`,
  DIET_CONFLICT: `Tell the user this dish does not fit their diet. Remove that dish (${REMOVE_HOW}) and offer one that fits. ${KEEP_LIMITS}`,
  OTHER_CITY: `Tell the user ordering from another city is blocked. Remove these dishes (${REMOVE_HOW}) and choose a restaurant with search_restaurants.`,
  RESTAURANT_CLOSED: `Tell the user the restaurant is closed. Remove its dishes (${REMOVE_HOW}) and choose an open restaurant with search_restaurants.`,
};

/** The error for the most serious blocking issue in the cart, or null if there is none. */
export function cartBlockingError(issues: CartIssue[]): DomainError | null {
  const blocking = issues.filter((i) => i.blocking);
  const code = BLOCKING_ORDER.find((k) => blocking.some((i) => i.code === k));
  if (!code) return null;
  const messages = blocking.filter((i) => i.code === code).map((i) => i.message);
  return new DomainError(code, messages.join(" "), CART_FIX[code], { issues: blocking });
}

// ---------------------------------------------------------------------------
// The view_cart shape

export type CartView = {
  restaurant: { id: string; name: string; city: string; cuisine: string; is_open: boolean } | null;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    veg_type: string;
    allergens: string[];
  }>;
  breakdown: PriceBreakdown | null;
  eta_minutes: number | null;
  warnings: CartIssue[];
  applied: ReturnType<typeof appliedSummary>;
  notes: string[];
  message: string;
  next_step: string;
};

function cartNextStep(items: CartItem[], issues: CartIssue[]): string {
  if (items.length === 0) return "The cart is empty. Find a dish with search_restaurants or get_menu, then call add_to_cart.";
  const blocking = issues.filter((i) => i.blocking);
  if (blocking.length > 0) {
    return `preview_order will refuse this cart: ${blocking.map((i) => i.message).join(" ")} Tell the user, and remove those dishes (${REMOVE_HOW}) before preview_order.`;
  }
  return "Call preview_order and show its result to the user. Call place_order only after the user says yes.";
}

export async function buildCartView(q: Queryable, userId: string, c: EffectiveConstraints, message?: string): Promise<CartView> {
  const items = await loadCartItems(q, userId);
  const issues = cartIssues(c, items);
  const first = items[0];
  return {
    restaurant: first
      ? { id: first.restaurant_id, name: first.restaurant_name, city: first.city, cuisine: first.cuisine, is_open: first.is_open }
      : null,
    items: items.map((i) => ({
      dish_id: i.dish_id,
      name: i.name,
      quantity: i.quantity,
      unit_price: i.price,
      line_total: i.price * i.quantity,
      veg_type: i.veg_type,
      allergens: i.allergens,
    })),
    breakdown: items.length > 0 ? cartBreakdown(items) : null,
    eta_minutes: cartEta(items, c),
    warnings: issues,
    applied: appliedSummary(c),
    notes: c.notes,
    message: message ?? (items.length === 0 ? "The cart is empty." : `The cart has ${items.length} dish line(s) from ${first.restaurant_name}.`),
    next_step: cartNextStep(items, issues),
  };
}

export async function viewCart(ctx: Ctx): Promise<CartView> {
  const c = await loadConstraints(ctx.db, ctx.userId);
  return buildCartView(ctx.db, ctx.userId, c);
}

// ---------------------------------------------------------------------------
// add_to_cart

export type AddToCartInput = {
  dish_id: string;
  quantity?: number | null;
  mode?: "add" | "set" | null;
  replace_cart?: boolean | null;
  avoid_allergens?: string[] | null;
  diet?: Diet | null;
};

const DISH_ID_PATTERN = /^D\d{4}$/;

function invalid(message: string): DomainError {
  return new DomainError("INVALID_INPUT", message, "Fix the argument and call again.");
}

function validateAddInput(input: AddToCartInput): void {
  if (typeof input.dish_id !== "string") throw invalid("dish_id is required, e.g. D0001.");
  if (input.mode != null && input.mode !== "add" && input.mode !== "set") throw invalid("mode must be 'add' or 'set'.");
  const q = input.quantity;
  if (q != null && (typeof q !== "number" || !Number.isInteger(q) || q < 0)) {
    throw invalid("quantity must be a whole number, 0 or more.");
  }
  if (q === 0 && input.mode !== "set") throw invalid("quantity 0 removes a dish and needs mode 'set'.");
  if (input.replace_cart != null && typeof input.replace_cart !== "boolean") throw invalid("replace_cart must be true or false.");
  validateRequestConstraints({ avoid_allergens: input.avoid_allergens, diet: input.diet });
}

/**
 * Saves chat-stated allergens and a stricter diet on the cart (L2). They only add:
 * `c` already holds what was saved before. Call it before any check, in a transaction
 * that returns its refusals instead of throwing them, or the save is rolled back.
 */
export async function saveChatConstraints(q: Queryable, userId: string, c: EffectiveConstraints): Promise<void> {
  const extraAllergens = [...c.sessionAllergens.known, ...c.sessionAllergens.unverifiable];
  const extraDiet = c.diet !== c.profileDiet ? c.diet : null;
  await q.query(`UPDATE carts SET extra_allergens = $2, extra_diet = $3, updated_at = now() WHERE user_id = $1`, [
    userId,
    extraAllergens,
    extraDiet,
  ]);
}

export type ChatLimits = { avoid_allergens?: string[] | null; diet?: Diet | null };

/** Saves an allergy or diet stated in chat when there is no other cart change to save it with. */
export async function rememberChatLimits(ctx: Ctx, limits: ChatLimits): Promise<void> {
  await ctx.db.tx(async (q) => {
    await lockCart(q, ctx.userId);
    await saveChatConstraints(q, ctx.userId, await loadConstraints(q, ctx.userId, limits));
  });
}

type DishRow = Omit<CartItem, "quantity">;

async function loadDish(q: Queryable, dishId: string): Promise<DishRow | null> {
  if (!DISH_ID_PATTERN.test(dishId)) return null;
  const [dish] = await q.query<DishRow>(
    `SELECT d.id AS dish_id, d.name, d.price, d.veg_type, d.jain_friendly, d.allergens, d.prep_minutes,
            r.id AS restaurant_id, r.name AS restaurant_name, r.city, r.cuisine, r.is_open, r.lat, r.lng
       FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
      WHERE d.id = $1`,
    [dishId],
  );
  return dish ?? null;
}

/** Refuses a dish the user must not have, or that cannot be ordered now. Other-city dishes are allowed (L6). */
function refuseDish(c: EffectiveConstraints, dish: DishRow, cartItems: CartItem[]): DomainError | null {
  const issues = dishIssues(c, dish).filter((i) => i.code !== "OTHER_CITY");
  const code = BLOCKING_ORDER.find((k) => issues.some((i) => i.code === k));
  if (!code) return null;
  const message = issues.filter((i) => i.code === code).map((i) => i.message).join(" ");
  const nextStep =
    code === "RESTAURANT_CLOSED"
      ? "Tell the user the restaurant is closed and offer dishes from open restaurants (search_restaurants)."
      : "Do not add it. Tell the user why, and offer a dish marked allowed in get_menu or one from search_restaurants. " + KEEP_LIMITS;
  const cartWarnings = cartIssues(c, cartItems).filter((i) => i.blocking);
  return new DomainError(code, message, nextStep, {
    dish_id: dish.dish_id,
    issues,
    allergens: judgeDish(c, dish, dish.cuisine).conflicts,
    ...(cartWarnings.length > 0 ? { cart_warnings: cartWarnings } : {}),
  });
}

async function removeLine(q: Queryable, userId: string, dishId: string): Promise<boolean> {
  const removed = await q.query(`DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2 RETURNING dish_id`, [userId, dishId]);
  return removed.length > 0;
}

/** Bumps the version (invalidating confirmation ids) and frees the restaurant when the cart is empty. */
async function touchCart(q: Queryable, userId: string, restaurantId: string | null): Promise<void> {
  await q.query(
    `UPDATE carts
        SET version = version + 1, updated_at = now(),
            restaurant_id = CASE WHEN EXISTS (SELECT 1 FROM cart_items WHERE user_id = $1) THEN $2 ELSE NULL END
      WHERE user_id = $1`,
    [userId, restaurantId],
  );
}

export async function addToCart(ctx: Ctx, input: AddToCartInput): Promise<CartView> {
  validateAddInput(input);
  const mode = input.mode ?? "add";
  const quantity = input.quantity ?? 1;

  const outcome = await ctx.db.tx(async (q): Promise<Outcome<CartView>> => {
    const cart = await lockCart(q, ctx.userId);
    const c = await loadConstraints(q, ctx.userId, { avoid_allergens: input.avoid_allergens, diet: input.diet });
    // Saved before any check, so a refused add still keeps what the user said (L2).
    await saveChatConstraints(q, ctx.userId, c);

    const dish = await loadDish(q, input.dish_id);
    if (!dish) {
      return {
        ok: false,
        error: new DomainError("DISH_NOT_FOUND", `No dish with id ${input.dish_id}.`, "Use dish ids from search_restaurants or get_menu."),
      };
    }
    const items = await loadCartItems(q, ctx.userId);

    if (mode === "set" && quantity === 0) {
      // Removing a dish is always allowed, even one the user may no longer have.
      const removed = await removeLine(q, ctx.userId, dish.dish_id);
      if (removed) await touchCart(q, ctx.userId, cart.restaurant_id);
      const message = removed ? `${CART_UPDATED_MESSAGE} Removed ${dish.name}.` : `${dish.name} was not in the cart; nothing changed.`;
      return { ok: true, value: await buildCartView(q, ctx.userId, c, message) };
    }

    const refusal = refuseDish(c, dish, items);
    if (refusal) return { ok: false, error: refusal };

    const otherRestaurant = items.some((i) => i.restaurant_id !== dish.restaurant_id);
    if (otherRestaurant && !input.replace_cart) {
      return {
        ok: false,
        error: new DomainError(
          "CART_HAS_OTHER_RESTAURANT",
          `The cart has dishes from ${items[0].restaurant_name}; a cart holds one restaurant.`,
          "Ask the user whether to empty the cart. Only if they agree, call add_to_cart again with replace_cart: true.",
          { cart_restaurant_id: items[0].restaurant_id },
        ),
      };
    }
    const existing = otherRestaurant ? 0 : (items.find((i) => i.dish_id === dish.dish_id)?.quantity ?? 0);
    const newQuantity = mode === "set" ? quantity : existing + quantity;
    if (newQuantity > MAX_QUANTITY_PER_LINE) {
      return {
        ok: false,
        error: new DomainError(
          "QUANTITY_LIMIT",
          `At most ${MAX_QUANTITY_PER_LINE} of one dish per order; this would make ${newQuantity}.`,
          `Tell the user the limit is ${MAX_QUANTITY_PER_LINE} per dish.`,
          { dish_id: dish.dish_id, in_cart: existing, requested: newQuantity, max: MAX_QUANTITY_PER_LINE },
        ),
      };
    }

    // Emptied only now, after every check passed: this transaction commits even when
    // the add is refused (to keep the chat allergens), so an earlier delete would stick.
    if (otherRestaurant) await q.query(`DELETE FROM cart_items WHERE user_id = $1`, [ctx.userId]);

    await q.query(
      `INSERT INTO cart_items (user_id, dish_id, quantity) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [ctx.userId, dish.dish_id, newQuantity],
    );
    await touchCart(q, ctx.userId, dish.restaurant_id);

    let message = CART_UPDATED_MESSAGE;
    if (otherRestaurant) message += ` Emptied the dishes from ${items[0].restaurant_name} first.`;
    if (dish.city !== c.city) {
      message += ` Warning: ${dish.restaurant_name} is in ${dish.city} and the user is in ${c.city}; preview_order and place_order will refuse this cart (OTHER_CITY).`;
    }
    return { ok: true, value: await buildCartView(q, ctx.userId, c, message) };
  });

  return unwrap(outcome);
}

// ---------------------------------------------------------------------------
// Clearing (the user's own "empty my cart" in the web UI)

/** Empties the cart and forgets the chat-stated allergens and diet (L2). */
export async function clearCart(ctx: Ctx): Promise<CartView> {
  return ctx.db.tx(async (q) => {
    await lockCart(q, ctx.userId);
    await q.query(`DELETE FROM cart_items WHERE user_id = $1`, [ctx.userId]);
    await q.query(
      `UPDATE carts SET restaurant_id = NULL, version = version + 1, extra_allergens = '{}', extra_diet = NULL, updated_at = now()
        WHERE user_id = $1`,
      [ctx.userId],
    );
    const c = await loadConstraints(q, ctx.userId);
    return buildCartView(q, ctx.userId, c, "The cart is empty, and allergens or diet stated in chat were cleared.");
  });
}
