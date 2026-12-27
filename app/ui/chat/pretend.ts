// What stands in for the server on /ui/chat: a tray, an order and a Genie that answers
// from a script. Pure functions, in the shapes the real server sends (a test parses them
// with lib/tools/schemas.ts).

import type { ChatMessage } from "@/components/chat/chat-types";
import { canSayYes, type Bill } from "@/components/chat/read/bill";
import type { PlaceOutput, PreviewOutput } from "@/components/chat/read/tools";
import type { AddToCartInput, Cart, Order } from "@/lib/client/api";
import { priceBreakdown } from "@/lib/domain/pricing";
import { canCancel, cancelDeadline, orderStatus, orderTimeline } from "@/lib/domain/status";
import { amountsInYes, isAffirmative } from "@/lib/genie/affirm";

type Item = Cart["items"][number];
type Restaurant = NonNullable<Cart["restaurant"]>;
type Parts = ChatMessage["parts"];

/** A dish the pretend tray can hold, and where it is from. */
export type MenuDish = { restaurant: Restaurant; item: Item };

/** "Under ₹300", as asked for in the made-up chats: a bill over ₹350 is refused, as on the server. */
const LIMIT = 300;
const MARGIN = 50;

/** A tray holding these items. */
export function trayOf(cart: Cart, restaurant: Restaurant | null, items: Item[]): Cart {
  const priced = items.map((item) => ({ ...item, line_total: item.unit_price * item.quantity }));
  if (priced.length === 0) return { ...cart, restaurant: null, items: [], breakdown: null, eta_minutes: null };
  const breakdown = priceBreakdown(priced.map((item) => ({ unitPrice: item.unit_price, quantity: item.quantity })));
  return { ...cart, restaurant, items: priced, breakdown, eta_minutes: 24 };
}

/** The tray after a change from a card or a stepper. */
export function changeTray(cart: Cart, input: AddToCartInput, dish: MenuDish): Cart {
  const kept = input.replace_cart ? [] : cart.items;
  const now = kept.find((item) => item.dish_id === input.dish_id)?.quantity ?? 0;
  const quantity = input.mode === "set" ? (input.quantity ?? 1) : now + (input.quantity ?? 1);
  const changed = { ...dish.item, quantity };
  const items = now > 0 ? kept.map((item) => (item.dish_id === input.dish_id ? changed : item)) : [...kept, changed];
  return trayOf(cart, dish.restaurant, items.filter((item) => item.quantity > 0));
}

/** An order placed at `placedAt`, as it is at `now`. The status rules are the server's own. */
export function orderAt(lines: Item[], restaurant: { id: string; name: string }, placedAt: Date, now: Date, cancelledAt: Date | null = null): Order {
  const times = { placedAt, cancelledAt, now };
  return {
    order_id: "ord_7k2qx9m4tb",
    status: orderStatus(times),
    timeline: orderTimeline(times).map((step) => ({ ...step, at: step.at.toISOString() })),
    placed_at: placedAt.toISOString(),
    estimated_delivery_at: new Date(placedAt.getTime() + 180_000).toISOString(),
    can_cancel: canCancel(times),
    cancel_deadline: cancelDeadline(placedAt).toISOString(),
    restaurant,
    items: lines.map(({ dish_id, name, quantity, unit_price, line_total }) => ({ dish_id, name, quantity, unit_price, line_total })),
    breakdown: priceBreakdown(lines.map((line) => ({ unitPrice: line.unit_price, quantity: line.quantity }))),
    payment_method: "COD",
    delivery_address: "14 Hauz Khas Village, Delhi",
    eta_minutes: 24,
    message: "",
    next_step: "",
  };
}

// ---- Genie ----

function toolPart(name: string, input: object, output: unknown): Parts[number] {
  return { type: `tool-${name}`, toolCallId: crypto.randomUUID(), state: "output-available", input, output } as Parts[number];
}

function refused(code: string, details: object = {}) {
  return { error: { code, message: "", next_step: "", details } };
}

const say = (text: string): Parts[number] => ({ type: "text", text, state: "done" });

export function previewOf(cart: Cart, now: Date): PreviewOutput {
  const total = cart.breakdown!.total;
  return {
    confirmation_id: `cnf_${crypto.randomUUID()}`,
    expires_at: new Date(now.getTime() + 600_000).toISOString(),
    expires_in_seconds: 600,
    restaurant: { id: cart.restaurant!.id, name: cart.restaurant!.name, city: cart.restaurant!.city },
    items: cart.items.map(({ dish_id, name, quantity, unit_price, line_total }) => ({ dish_id, name, quantity, unit_price, line_total })),
    breakdown: cart.breakdown!,
    payment_method: "COD",
    delivery_address: "14 Hauz Khas Village, Delhi",
    eta_minutes: 24,
    warnings: [],
    needs_second_confirmation: total > 2000,
    limit_inr: 2000,
    message: "",
    next_step: "",
  };
}

export function placeOf(bill: Bill, now: Date): PlaceOutput {
  return {
    order_id: "ord_7k2qx9m4tb",
    status: "PLACED",
    placed_at: now.toISOString(),
    restaurant_id: "R069",
    items: bill.items.map((item) => ({ dish_id: item.dishId, name: item.name, quantity: item.quantity, unit_price: item.unitPrice, line_total: item.lineTotal })),
    breakdown: { subtotal: bill.subtotal, gst: bill.gst, delivery_fee: bill.deliveryFee, total: bill.total },
    payment_method: "COD",
    delivery_address: bill.deliveryAddress,
    eta_minutes: 24,
    estimated_delivery_at: new Date(now.getTime() + 180_000).toISOString(),
    cancellable_until: cancelDeadline(now).toISOString(),
    message: "",
    next_step: "",
  };
}

/** What Genie answers to a yes. The rules are the server's (lib/genie/guards.ts, lib/domain/checkout.ts). */
function answerYes(text: string, bill: Bill, now: Date): Parts {
  const input = { confirmation_id: bill.confirmationId };
  if (bill.state === "expired") {
    return [toolPart("place_order", input, refused("CONFIRMATION_EXPIRED")), say("That bill has expired. Shall I make a new one?")];
  }
  if (!canSayYes(bill)) {
    return [toolPart("place_order", input, refused("CART_CHANGED")), say("Your tray has changed since that bill. Shall I make a new one?")];
  }
  const amounts = amountsInYes(text);
  if (amounts?.some((amount) => amount !== bill.total)) {
    return [toolPart("place_order", input, refused("GENIE_WAIT_FOR_USER")), say(`The total is ₹${bill.total}, not ₹${amounts.join(", ₹")}. Nothing was ordered.`)];
  }
  if (bill.needsSecondConfirmation && bill.state !== "second-ask") {
    const output = refused("SECOND_CONFIRMATION_REQUIRED", { total: bill.total });
    return [toolPart("place_order", input, output), say(`This is above your limit. Say ‘yes, ${bill.total}’ to confirm.`)];
  }
  return [toolPart("place_order", input, placeOf(bill, now)), say("Done! Your food is on its way.")];
}

/** The same parts as a new reply: each tool call needs an id of its own. */
function withNewIds(parts: Parts): Parts {
  return parts.map((part) => ("toolCallId" in part ? { ...part, toolCallId: crypto.randomUUID() } : part));
}

/** What Genie answers: a bill for "bill", an order for a yes, and `picks` for anything else. */
export function answer(text: string, cart: Cart, bill: Bill | null, picks: Parts, now: Date): Parts {
  if (/bill/i.test(text)) {
    const total = cart.breakdown?.total;
    if (total === undefined) return [toolPart("preview_order", {}, refused("CART_EMPTY")), say("Your tray is empty. What would you like to eat?")];
    if (total > LIMIT + MARGIN && total <= 2000) {
      const output = refused("BUDGET_EXCEEDED", { total, max_total: LIMIT });
      return [toolPart("preview_order", { max_total: LIMIT }, output), say(`That comes to ₹${total}, over the ₹${LIMIT} you asked for. Shall I take something out?`)];
    }
    return [toolPart("preview_order", { max_total: LIMIT }, previewOf(cart, now)), say(`Here is your bill: ₹${total} all-in. Shall I place it?`)];
  }
  // A bare yes counts only right after the bill, or after the amount was asked for.
  const isYes = amountsInYes(text) !== null || (isAffirmative(text) && bill?.justAsked === true);
  if (bill && bill.state !== "placed" && isYes) return answerYes(text, bill, now);
  return withNewIds(picks);
}

/** Long enough to fill any screen twice. */
export const LONG_REPLY = Array.from(
  { length: 12 },
  (_, i) =>
    `**${i + 1}.** Pav bhaji is mashed vegetables cooked with butter and spices, served with soft buttered rolls. It is filling, it travels well, and most kitchens will make it milder or hotter if you ask before they start.`,
).join("\n\n");

/** A reply as it arrives: each tool call first running, then done; then the words, a few at a time. */
export function streamSteps(parts: Parts): Parts[] {
  const steps: Parts[] = [];
  let done: Parts = [];
  for (const part of parts) {
    if (part.type === "text") {
      const words = part.text.split(/(?<=\s)/);
      for (let n = 4; n < words.length; n += 4) steps.push([...done, { ...part, text: words.slice(0, n).join("") }]);
    } else {
      const waiting = { ...part, state: "input-available", output: undefined } as Parts[number];
      // Ten steps of waiting, so the running row can be seen.
      for (let i = 0; i < 10; i += 1) steps.push([...done, waiting]);
    }
    done = [...done, part];
    steps.push(done);
  }
  return steps;
}
