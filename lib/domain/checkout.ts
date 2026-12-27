// preview_order and place_order (docs/plan.md sections 2.5 items 5-6 and 2.6).
//
// preview_order checks the cart and stores a confirmation: a snapshot bound to the
// user, the cart version and the price, valid for 10 minutes. place_order turns
// exactly one valid confirmation into exactly one order. All expiry checks use
// the database clock (now()), never the Node clock.

import { randomBytes } from "node:crypto";
import {
  CONFIRMATION_TTL_SECONDS,
  DELIVERY_AFTER_SECONDS,
  FLEXIBLE_BUDGET_MARGIN_INR,
  PAYMENT_METHOD,
} from "@/lib/config";
import type { Queryable } from "@/lib/db/client";
import {
  cartBlockingError,
  cartBreakdown,
  cartEta,
  cartIssues,
  lockCart,
  loadCartItems,
  saveChatConstraints,
  type CartItem,
  type CartRow,
  type ChatLimits,
} from "./cart";
import { loadConstraints, type BudgetMode, type EffectiveConstraints } from "./constraints";
import { unwrap, type Ctx, type Outcome } from "./context";
import { DomainError, isDomainError } from "./errors";
import { etaWarnings } from "./eta";
import { secondConfirmationLimit, type PriceBreakdown } from "./pricing";
import { cancelDeadline } from "./status";

const PREVIEW_AGAIN = "Call preview_order again and show the new preview to the user before placing.";

type Warning = { code: string; message: string };

type SnapshotItem = { dish_id: string; name: string; quantity: number; unit_price: number };

function snapshotOf(items: CartItem[]): SnapshotItem[] {
  return items.map((i) => ({ dish_id: i.dish_id, name: i.name, quantity: i.quantity, unit_price: i.price }));
}

function withLineTotals(items: SnapshotItem[]) {
  return items.map((i) => ({ ...i, line_total: i.unit_price * i.quantity }));
}

async function deliveryAddress(q: Queryable, userId: string, city: string): Promise<string> {
  const [row] = await q.query<{ address_line: string | null }>(`SELECT address_line FROM users WHERE id = $1`, [userId]);
  return row?.address_line?.trim() || `${city} city centre`;
}

// ---------------------------------------------------------------------------
// preview_order

export type PreviewInput = ChatLimits & {
  max_total?: number | null;
  budget_mode?: BudgetMode | null;
  max_eta_minutes?: number | null;
};

export type PreviewResult = {
  confirmation_id: string;
  expires_at: Date;
  expires_in_seconds: number;
  restaurant: { id: string; name: string; city: string };
  items: Array<SnapshotItem & { line_total: number }>;
  breakdown: PriceBreakdown;
  payment_method: string;
  delivery_address: string;
  eta_minutes: number;
  warnings: Warning[];
  needs_second_confirmation: boolean;
  limit_inr: number;
  message: string;
  next_step: string;
};

/** The "under ₹X" rule at preview: strict never above X; flexible up to X + 50 with a warning. */
function checkRequestedBudget(c: EffectiveConstraints, total: number): Warning | null {
  if (c.maxTotal === null || total <= c.maxTotal) return null;
  const x = c.maxTotal;
  const fix = `Tell the user the total is ₹${total}, over their ₹${x}, and offer to remove or swap dishes. No confirmation id was issued.`;
  if (c.budgetMode === "strict") {
    throw new DomainError("BUDGET_STRICT_EXCEEDED", `The total ₹${total} is above the user's strict limit of ₹${x}.`, fix, { total, max_total: x });
  }
  if (total > x + FLEXIBLE_BUDGET_MARGIN_INR) {
    throw new DomainError("BUDGET_EXCEEDED", `The total ₹${total} is more than ₹${FLEXIBLE_BUDGET_MARGIN_INR} over the user's ₹${x}.`, fix, { total, max_total: x });
  }
  return { code: "OVER_REQUESTED_BUDGET", message: `The total ₹${total} is ₹${total - x} over the user's ₹${x}; say so and ask.` };
}

function previewWarnings(c: EffectiveConstraints, input: PreviewInput, total: number, eta: number): Warning[] {
  const warnings: Warning[] = [];
  if (input.budget_mode && c.maxTotal === null) {
    warnings.push({
      code: "BUDGET_MODE_IGNORED",
      message: "budget_mode was ignored because no max_total was given. To apply the user's limit, call preview_order again with max_total and budget_mode.",
    });
  }
  const budget = checkRequestedBudget(c, total);
  if (budget) warnings.push(budget);
  if (total > c.budgetInr) {
    warnings.push({ code: "OVER_SAVED_BUDGET", message: `The total ₹${total} is over the user's saved budget of ₹${c.budgetInr} per order.` });
  }
  const timeLimit = c.etaLimitIsDefault ? `our usual ${c.etaLimitMinutes} minutes` : `the ${c.etaLimitMinutes}-minute limit`;
  for (const code of etaWarnings(eta, c.etaLimitMinutes)) {
    warnings.push({
      code,
      message: code === "ETA_OVER_50" ? `Delivery takes about ${eta} min, over 50 min.` : `Delivery takes about ${eta} min, over ${timeLimit}.`,
    });
  }
  if (c.allergens.unverifiable.length > 0) {
    warnings.push({ code: "UNVERIFIED_ALLERGEN", message: `Our data cannot check for ${c.allergens.unverifiable.join(", ")}; confirm with the restaurant.` });
  }
  return warnings;
}

function previewNextStep(warnings: Warning[], needsSecond: boolean): string {
  const parts: string[] = [];
  if (warnings.length > 0) parts.push("Tell the user about each warning.");
  parts.push("Show this to the user, wait for yes, then call place_order with confirmation_id.");
  if (needsSecond) parts.push("place_order will refuse once and ask for a second explicit confirmation.");
  return parts.join(" ");
}

/** Checks the cart and writes the confirmation. Throws a DomainError, before writing anything, if the cart may not be ordered. */
async function createPreview(
  q: Queryable,
  userId: string,
  cart: CartRow,
  c: EffectiveConstraints,
  input: PreviewInput,
): Promise<PreviewResult> {
  const items = await loadCartItems(q, userId);
  if (items.length === 0) {
    throw new DomainError("CART_EMPTY", "The cart is empty.", "Add a dish with add_to_cart, then call preview_order.");
  }
  const blocking = cartBlockingError(cartIssues(c, items));
  if (blocking) throw blocking;

  const breakdown = cartBreakdown(items);
  const eta = cartEta(items, c)!;
  const warnings = previewWarnings(c, input, breakdown.total, eta);
  const limit = secondConfirmationLimit(c.budgetInr);
  const needsSecond = breakdown.total > limit;
  const snapshot = snapshotOf(items);
  const address = await deliveryAddress(q, userId, c.city);

  const id = `cnf_${randomBytes(24).toString("base64url")}`;
  const [row] = await q.query<{ expires_at: Date }>(
    `INSERT INTO confirmations
       (id, user_id, cart_version, restaurant_id, items, subtotal, gst, delivery_fee, total, eta_minutes,
        needs_second, limit_inr, max_total, budget_mode, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, now() + make_interval(secs => $15))
     RETURNING expires_at`,
    [
      id, userId, cart.version, items[0].restaurant_id, JSON.stringify(snapshot),
      breakdown.subtotal, breakdown.gst, breakdown.delivery_fee, breakdown.total, eta,
      needsSecond, limit, c.maxTotal, c.maxTotal === null ? null : c.budgetMode, CONFIRMATION_TTL_SECONDS,
    ],
  );

  return {
    confirmation_id: id,
    expires_at: row.expires_at,
    expires_in_seconds: CONFIRMATION_TTL_SECONDS,
    restaurant: { id: items[0].restaurant_id, name: items[0].restaurant_name, city: items[0].city },
    items: withLineTotals(snapshot),
    breakdown,
    payment_method: PAYMENT_METHOD,
    delivery_address: address,
    eta_minutes: eta,
    warnings,
    needs_second_confirmation: needsSecond,
    limit_inr: limit,
    message: `Preview: ₹${breakdown.total} all-in (₹${breakdown.subtotal} food + ₹${breakdown.gst} GST + ₹${breakdown.delivery_fee} delivery), cash on delivery, about ${eta} min.`,
    next_step: previewNextStep(warnings, needsSecond),
  };
}

const BUDGET_REFUSALS: ReadonlySet<string> = new Set(["BUDGET_STRICT_EXCEEDED", "BUDGET_EXCEEDED"]);

export async function previewOrder(ctx: Ctx, input: PreviewInput = {}): Promise<PreviewResult> {
  const outcome = await ctx.db.tx(async (q): Promise<Outcome<PreviewResult>> => {
    const cart = await lockCart(q, ctx.userId);
    const c = await loadConstraints(q, ctx.userId, input);
    await saveChatConstraints(q, ctx.userId, c);
    try {
      return { ok: true, value: await createPreview(q, ctx.userId, cart, c, input) };
    } catch (err) {
      // A refusal is returned, not thrown, so the allergy or diet just saved is committed.
      if (!isDomainError(err)) throw err;
      // The user just set a limit this cart breaks, so a bill they saw before it must not be placed.
      if (BUDGET_REFUSALS.has(err.code)) await q.query(`UPDATE carts SET version = version + 1 WHERE user_id = $1`, [ctx.userId]);
      return { ok: false, error: err };
    }
  });
  return unwrap(outcome);
}

// ---------------------------------------------------------------------------
// place_order

export type PlaceInput = { confirmation_id: string; confirm_total_inr?: number | null };

export type PlaceResult = {
  order_id: string;
  status: "PLACED";
  placed_at: Date;
  restaurant_id: string;
  items: Array<SnapshotItem & { line_total: number }>;
  breakdown: PriceBreakdown;
  payment_method: string;
  delivery_address: string;
  eta_minutes: number;
  estimated_delivery_at: Date;
  cancellable_until: Date;
  message: string;
  next_step: string;
};

type ConfirmationRow = {
  id: string;
  cart_version: number;
  restaurant_id: string;
  items: SnapshotItem[];
  subtotal: number;
  gst: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number;
  needs_second: boolean;
  limit_inr: number;
  second_prompted_at: Date | null;
  used_at: Date | null;
  order_id: string | null;
  expired: boolean;
};

function validatePlaceInput(input: PlaceInput): void {
  const id = input.confirmation_id;
  if (typeof id !== "string" || id.trim() === "" || id.length > 100) {
    throw new DomainError(
      "INVALID_INPUT",
      "confirmation_id is required.",
      "Call preview_order, show the result to the user, and call place_order with its confirmation_id only after they say yes.",
    );
  }
  const t = input.confirm_total_inr;
  if (t != null && (typeof t !== "number" || !Number.isInteger(t) || t < 0)) {
    throw new DomainError("INVALID_INPUT", "confirm_total_inr must be a whole number of rupees.", "Fix the argument and call again.");
  }
}

/** True if the cart still holds exactly the snapshot's dishes, quantities and prices. */
function sameAsSnapshot(items: CartItem[], snapshot: SnapshotItem[]): boolean {
  const now = snapshotOf(items);
  if (now.length !== snapshot.length) return false;
  const byId = new Map(snapshot.map((s) => [s.dish_id, s]));
  return now.every((i) => {
    const s = byId.get(i.dish_id);
    return s !== undefined && s.quantity === i.quantity && s.unit_price === i.unit_price;
  });
}

/** Steps 1-2 of plan 2.6: the confirmation must exist for this user, be unused and unexpired. */
async function lockConfirmation(q: Queryable, userId: string, id: string): Promise<ConfirmationRow> {
  const [conf] = await q.query<ConfirmationRow>(
    `SELECT id, cart_version, restaurant_id, items, subtotal, gst, delivery_fee, total, eta_minutes,
            needs_second, limit_inr, second_prompted_at, used_at, order_id, expires_at <= now() AS expired
       FROM confirmations WHERE id = $1 AND user_id = $2 FOR UPDATE`,
    [id, userId],
  );
  if (!conf) {
    throw new DomainError(
      "CONFIRMATION_NOT_FOUND",
      "No such confirmation for this user.",
      "Call preview_order, show the result to the user, and call place_order with its confirmation_id only after they say yes.",
    );
  }
  if (conf.used_at) {
    throw new DomainError(
      "CONFIRMATION_ALREADY_USED",
      `This confirmation was already used for order ${conf.order_id}. No new order was placed.`,
      `Use track_order with order_id ${conf.order_id}.`,
      { order_id: conf.order_id },
    );
  }
  if (conf.expired) {
    throw new DomainError("CONFIRMATION_EXPIRED", "This confirmation is older than 10 minutes.", PREVIEW_AGAIN);
  }
  return conf;
}

/**
 * Step 3 and amendment L15: the cart is unchanged, and still allowed under current data
 * and profile. A new delivery address also raises the cart version (updateProfile in
 * users.ts), so an order never goes to an address the preview did not show.
 */
async function recheckCart(q: Queryable, userId: string, conf: ConfirmationRow) {
  const cart = await lockCart(q, userId);
  const items = await loadCartItems(q, userId);
  const changed = new DomainError("CART_CHANGED", "The cart or the delivery address changed after the preview.", PREVIEW_AGAIN);
  if (cart.version !== conf.cart_version || !sameAsSnapshot(items, conf.items)) throw changed;
  const breakdown = cartBreakdown(items);
  if (breakdown.total !== conf.total) throw changed;

  const c = await loadConstraints(q, userId);
  const blocking = cartBlockingError(cartIssues(c, items));
  if (blocking) throw blocking;
  return { c, items, breakdown };
}

/**
 * Step 4: above min(budget, ₹2,000) the first call always refuses and records
 * that the amount was stated. Only a later call echoing the exact total passes.
 */
async function checkSecondConfirmation(
  q: Queryable,
  conf: ConfirmationRow,
  c: EffectiveConstraints,
  total: number,
  confirmTotal: number | null | undefined,
): Promise<DomainError | null> {
  const limit = Math.min(conf.limit_inr, secondConfirmationLimit(c.budgetInr));
  if (!conf.needs_second && total <= limit) return null;

  if (confirmTotal == null || conf.second_prompted_at === null) {
    await q.query(`UPDATE confirmations SET second_prompted_at = COALESCE(second_prompted_at, now()) WHERE id = $1`, [conf.id]);
    return new DomainError(
      "SECOND_CONFIRMATION_REQUIRED",
      `This order is ₹${total}, above the user's limit of ₹${limit}, so it needs a second explicit confirmation.`,
      `Ask the user to confirm ₹${total} again explicitly. Only if the user says yes, call place_order with the same confirmation_id and confirm_total_inr: ${total}. Never answer for the user.`,
      { total, limit_inr: limit, confirmation_id: conf.id },
    );
  }
  if (confirmTotal !== total) {
    throw new DomainError(
      "SECOND_CONFIRMATION_MISMATCH",
      `confirm_total_inr ₹${confirmTotal} does not match the order total ₹${total}.`,
      `Ask the user to confirm ₹${total} explicitly. Only if the user says yes, call place_order with confirm_total_inr: ${total}.`,
      { total, confirm_total_inr: confirmTotal },
    );
  }
  return null;
}

/** Step 5: use the confirmation, write the order, empty the cart and forget chat-stated limits. */
async function writeOrder(q: Queryable, userId: string, conf: ConfirmationRow, c: EffectiveConstraints, address: string) {
  const orderId = `ord_${randomBytes(8).toString("base64url").slice(0, 10)}`;
  const [order] = await q.query<{ placed_at: Date }>(
    `INSERT INTO orders (id, user_id, restaurant_id, confirmation_id, subtotal, gst, delivery_fee, total,
                         payment_method, delivery_address, lat, lng, eta_minutes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING placed_at`,
    [
      orderId, userId, conf.restaurant_id, conf.id, conf.subtotal, conf.gst, conf.delivery_fee, conf.total,
      PAYMENT_METHOD, address, c.location.lat, c.location.lng, conf.eta_minutes,
    ],
  );
  for (const item of conf.items) {
    await q.query(`INSERT INTO order_items (order_id, dish_id, name, quantity, unit_price) VALUES ($1, $2, $3, $4, $5)`, [
      orderId, item.dish_id, item.name, item.quantity, item.unit_price,
    ]);
  }
  await q.query(`UPDATE confirmations SET used_at = now(), order_id = $2 WHERE id = $1`, [conf.id, orderId]);
  await q.query(`DELETE FROM cart_items WHERE user_id = $1`, [userId]);
  await q.query(
    `UPDATE carts SET restaurant_id = NULL, version = version + 1, extra_allergens = '{}', extra_diet = NULL, updated_at = now()
      WHERE user_id = $1`,
    [userId],
  );
  return { orderId, placedAt: order.placed_at };
}

export async function placeOrder(ctx: Ctx, input: PlaceInput): Promise<PlaceResult> {
  validatePlaceInput(input);

  const outcome = await ctx.db.tx(async (q): Promise<Outcome<PlaceResult>> => {
    // Lock order: the confirmation row first, then the carts row. Every transaction
    // that takes both takes them in this order, so two of them can never each hold
    // one lock while waiting for the other (no deadlock).
    const conf = await lockConfirmation(q, ctx.userId, input.confirmation_id);
    const { c, breakdown } = await recheckCart(q, ctx.userId, conf);

    const secondRefusal = await checkSecondConfirmation(q, conf, c, breakdown.total, input.confirm_total_inr);
    // Returned, not thrown, so the recorded prompt is committed.
    if (secondRefusal) return { ok: false, error: secondRefusal };

    const address = await deliveryAddress(q, ctx.userId, c.city);
    const { orderId, placedAt } = await writeOrder(q, ctx.userId, conf, c, address);
    const cancellableUntil = cancelDeadline(placedAt);

    return {
      ok: true,
      value: {
        order_id: orderId,
        status: "PLACED",
        placed_at: placedAt,
        restaurant_id: conf.restaurant_id,
        items: withLineTotals(conf.items),
        breakdown,
        payment_method: PAYMENT_METHOD,
        delivery_address: address,
        eta_minutes: conf.eta_minutes,
        estimated_delivery_at: new Date(placedAt.getTime() + DELIVERY_AFTER_SECONDS * 1000),
        cancellable_until: cancellableUntil,
        message: `Order ${orderId} placed: ₹${breakdown.total}, cash on delivery. The simulated delivery takes about 3 minutes.`,
        next_step: `Tell the user the order is placed. It can be cancelled with cancel_order until ${cancellableUntil.toISOString()}; use track_order to follow it.`,
      },
    };
  });

  return unwrap(outcome);
}
