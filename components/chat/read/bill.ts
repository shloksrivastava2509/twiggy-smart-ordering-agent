// The bill: the newest order preview and what has happened to it since
// (specs/chat.md 4.2). The bill's Yes sends a chat message, so the server's guards
// decide; this only decides what the card shows.

import type { UIMessage } from "ai";
import { allergenWord } from "@/components/ui/labels";
import { justAsked, needsYesHold } from "@/components/voice/voice-text";
import { dishFacts, factsLine, latestApplied, restaurantCuisine, type DishFacts } from "./facts";
import { clockTime, rupees } from "./format";
import { refusalSentence } from "./trace";
import { refusalCode, resultOf, toolCalls, type Applied, type PlaceOutput, type PreviewOutput } from "./tools";

/**
 * waiting: the yes is up to the user. second-ask: above the limit, the server asked for
 * the amount. placed: ordered. out-of-date: the tray or the address changed. expired: past its 10
 * minutes. refused: a rule stopped the order. new-bill-refused: Genie asked for a newer
 * bill and a rule refused it, so this one is out of date and the reason replaces its button.
 */
export type BillState = "waiting" | "second-ask" | "placed" | "out-of-date" | "expired" | "refused" | "new-bill-refused";

export type BillItem = { dishId: string; name: string; quantity: number; unitPrice: number; lineTotal: number; facts: string | null };

/** One line of "Checked against your request": **bold** and the rest. */
export type Check = { bold: string; rest: string };

export type Bill = {
  confirmationId: string;
  /** The reply that showed this bill. */
  replyId: string;
  restaurantName: string;
  cuisine: string | null;
  etaMinutes: number;
  expiresAt: string;
  items: BillItem[];
  subtotal: number;
  gst: number;
  deliveryFee: number;
  total: number;
  paymentMethod: string;
  deliveryAddress: string;
  limit: number;
  needsSecondConfirmation: boolean;
  checks: Check[];
  state: BillState;
  /** What shows in place of the buttons when the bill can no longer be placed, or null. */
  notice: string | null;
  orderId: string | null;
  /** The tray changed after this bill, so what it holds now is not this order. */
  trayChanged: boolean;
  /** Genie's newest message showed this bill or asked for its second yes, so a bare "yes" answers it. */
  justAsked: boolean;
};

/** The only two states that offer the Yes button. */
export function canSayYes(bill: Bill): boolean {
  return bill.state === "waiting" || bill.state === "second-ask";
}

/** True if spoken words are a yes that the server will take as a yes to this bill, as it takes the button's. */
export function isYesTo(bill: Bill, words: string): boolean {
  return canSayYes(bill) && needsYesHold(words, bill);
}

/** True if a yes can place the order. Above the limit, the first yes only makes the server ask for the amount. */
export function yesCanPlace(bill: Bill): boolean {
  return bill.state === "second-ask" || (bill.state === "waiting" && !bill.needsSecondConfirmation);
}

/** A cart's dishes and quantities, to compare with the bill. */
export type CartLines = readonly { dish_id: string; quantity: number }[];

/** What a place_order refusal means for the bill. Null: no change (Genie asks again). */
function stateAfterRefusal(code: string): BillState | null {
  if (code === "SECOND_CONFIRMATION_REQUIRED" || code === "SECOND_CONFIRMATION_MISMATCH") return "second-ask";
  if (code === "CART_CHANGED") return "out-of-date";
  if (code === "CONFIRMATION_EXPIRED") return "expired";
  if (code === "GENIE_WAIT_FOR_USER" || code === "INVALID_INPUT") return null;
  return "refused";
}

/**
 * Refusals of a newer preview that leave no bill to say yes to. Others (a malformed call,
 * a fault on our side) leave the bill as it was.
 */
const NO_NEW_BILL = new Set([
  "CART_EMPTY",
  "BUDGET_EXCEEDED",
  "BUDGET_STRICT_EXCEEDED",
  "ALLERGEN_CONFLICT",
  "UNVERIFIABLE_ALLERGEN_RISK",
  "DIET_CONFLICT",
  "OTHER_CITY",
  "RESTAURANT_CLOSED",
]);

/** A refusal's code and details (the server's numbers, for the budget). */
type Stop = { code: string; details: unknown };

/** "₹416 is over your ₹300 limit. Reduce the tray, or tell Genie a new limit.", or the trace's words. */
function refusalNotice({ code, details }: Stop): string {
  if (code !== "BUDGET_EXCEEDED" && code !== "BUDGET_STRICT_EXCEEDED") return refusalSentence(code);
  const { total, max_total } = (details ?? {}) as { total?: unknown; max_total?: unknown };
  const over =
    typeof total === "number" && typeof max_total === "number"
      ? `${rupees(total)} is over your ${rupees(max_total)} limit`
      : "The total is over your limit";
  return `${over}. Reduce the tray, or tell Genie a new limit.`;
}

/** True if the cart holds exactly the bill's dishes and quantities. */
export function cartMatches(items: readonly BillItem[], cart: CartLines): boolean {
  if (items.length !== cart.length) return false;
  return items.every((item) => cart.some((line) => line.dish_id === item.dishId && line.quantity === item.quantity));
}

/** Each diet's tick, and what a dish must be to earn it. Non-veg allows everything, so it has none. */
const DIET_CHECKS: Partial<Record<Applied["diet"], { bold: string; fits: (dish: DishFacts) => boolean }>> = {
  veg: { bold: "Veg only", fits: (dish) => dish.vegType === "veg" },
  jain: { bold: "Jain", fits: (dish) => dish.vegType === "veg" && dish.jain === true },
  eggetarian: { bold: "No meat", fits: (dish) => dish.vegType === "veg" || dish.vegType === "egg" },
};

/**
 * "Veg only, both dishes", "No peanut in listed allergens", "Under ₹300, ₹31 to spare",
 * "Within 30 min, about 24". A limit is ticked only if every dish on the bill meets it. A
 * dish the chat knows nothing about (`facts`) meets none, so the bill never ticks what
 * nobody checked.
 */
export function billChecks(preview: PreviewOutput, applied: Applied | null, facts: ReadonlyMap<string, DishFacts>): Check[] {
  if (!applied) return [];
  const checks: Check[] = [];
  const n = preview.items.length;
  const which = n === 2 ? ", both dishes" : n > 2 ? `, all ${n} dishes` : "";
  const everyDish = (fits: (dish: DishFacts) => boolean) =>
    preview.items.every((item) => {
      const dish = facts.get(item.dish_id);
      return dish !== undefined && fits(dish);
    });

  const diet = DIET_CHECKS[applied.diet];
  if (diet && everyDish(diet.fits)) checks.push({ bold: diet.bold, rest: which });
  const absent = applied.allergens.filter((tag) => everyDish((dish) => !dish.allergens.includes(tag)));
  if (absent.length > 0) checks.push({ bold: `No ${absent.map(allergenWord).join(", ")}`, rest: " in listed allergens" });
  const total = preview.breakdown.total;
  if (applied.max_total !== null && total <= applied.max_total) {
    checks.push({ bold: `Under ${rupees(applied.max_total)}`, rest: `, ${rupees(applied.max_total - total)} to spare` });
  }
  if (applied.eta_limit_used !== null && preview.eta_minutes <= applied.eta_limit_used) {
    checks.push({ bold: `Within ${applied.eta_limit_used} min`, rest: `, about ${preview.eta_minutes}` });
  }
  return checks;
}

/**
 * True if a dish on the bill lists an allergen the user avoids now. An allergy can be told
 * after the bill was made; the server then refuses the order, so the bill must not offer a Yes.
 */
function listsAvoidedAllergen(items: readonly BillItem[], applied: Applied | null, facts: ReadonlyMap<string, DishFacts>): boolean {
  const avoided = applied?.allergens ?? [];
  return items.some((item) => facts.get(item.dishId)?.allergens.some((tag) => avoided.includes(tag)));
}

/** The id of the newest finished preview_order call, successful or refused, or null. */
export function newestPreviewCall(messages: readonly UIMessage[]): string | null {
  let id: string | null = null;
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const call of toolCalls(message)) {
      if (call.name === "preview_order" && call.status === "done") id = call.id;
    }
  }
  return id;
}

/** The id of the newest message from the user, or null. */
function newestQuestion(messages: readonly UIMessage[]): string | null {
  return messages.findLast((message) => message.role === "user")?.id ?? null;
}

/**
 * The tray was changed, here or in another tab or app. The server cancels a bill on any
 * change, even one undone later, so the change is remembered by what came before it: the
 * newest preview call. That bill stays out of date. If Genie was answering (`busy`), his reply may hold a
 * bill made just before the change, so the question he was answering is remembered too.
 * Returns the new list (the same list if nothing was added).
 */
export function noteTrayChange(changes: readonly string[], messages: readonly UIMessage[], busy: boolean): readonly string[] {
  const before = [newestPreviewCall(messages), busy ? newestQuestion(messages) : null];
  const added = before.filter((id) => id !== null && !changes.includes(id)) as string[];
  return added.length === 0 ? changes : [...changes, ...added];
}

/**
 * The bill to show: the newest successful preview in the chat, with its state. There is
 * only ever this one, so no earlier bill can offer a Yes.
 * `cart` is the tray now (null while it may be old): any difference from the bill makes
 * it out of date. `now` is the time in ms, for expiry. `trayChanges`: what came before
 * each tray change (noteTrayChange).
 */
export function currentBill(
  messages: readonly UIMessage[],
  cart: CartLines | null,
  now: number,
  trayChanges: readonly string[] = [],
): Bill | null {
  let found: { preview: PreviewOutput; replyId: string } | null = null;
  let state: BillState = "waiting";
  let stop: Stop | null = null;
  let orderId: string | null = null;
  let trayChanged = false;
  let question = "";

  // Any change to the tray cancels the bill for good, unless it was already ordered.
  function cancelBill() {
    trayChanged = true;
    if (state === "placed") return;
    state = "out-of-date";
    stop = null;
  }

  for (const message of messages) {
    if (message.role === "user") question = message.id;
    if (message.role !== "assistant") continue;
    for (const call of toolCalls(message)) {
      if (call.status !== "done") continue;
      const code = refusalCode(call.output);

      if (call.name === "preview_order") {
        const preview = resultOf<PreviewOutput>(call, "preview_order");
        if (preview) {
          found = { preview, replyId: message.id };
          state = "waiting";
          stop = null;
          orderId = null;
          trayChanged = false;
        } else if (found && code && NO_NEW_BILL.has(code) && state !== "placed") {
          state = "new-bill-refused";
          stop = { code, details: (call.output as { error: { details?: unknown } }).error.details };
        }
        if (found && (trayChanges.includes(call.id) || trayChanges.includes(question))) cancelBill();
        continue;
      }
      if (!found) continue;

      if (call.name === "add_to_cart" && !code) cancelBill();
      if (call.name !== "place_order") continue;
      const placed = resultOf<PlaceOutput>(call, "place_order");
      if (placed) {
        state = "placed";
        orderId = placed.order_id;
        continue;
      }
      // Once cancelled, no answer to an earlier yes brings the bill back.
      if (!code || state === "placed" || trayChanged) continue;
      const next = stateAfterRefusal(code);
      if (!next) continue;
      state = next;
      stop = next === "refused" ? { code, details: null } : null;
    }
  }
  if (!found) return null;

  const { preview, replyId } = found;
  const facts = dishFacts(messages);
  const applied = latestApplied(messages);
  const items = preview.items.map((item) => ({
    dishId: item.dish_id,
    name: item.name,
    quantity: item.quantity,
    unitPrice: item.unit_price,
    lineTotal: item.line_total,
    facts: factsLine(facts.get(item.dish_id)),
  }));

  if (state === "waiting" || state === "second-ask") {
    if (cart && !cartMatches(items, cart)) state = "out-of-date";
    else if (now >= Date.parse(preview.expires_at)) state = "expired";
    else if (listsAvoidedAllergen(items, applied, facts)) {
      state = "new-bill-refused";
      stop = { code: "ALLERGEN_CONFLICT", details: null };
    }
  }
  // CART_CHANGED also means a new delivery address. Then the tray is as it was.
  const trayDiffers = trayChanged || (cart !== null && !cartMatches(items, cart));
  const notice =
    state === "out-of-date"
      ? `${trayDiffers ? "The tray" : "Your order details"} changed, so this bill is out of date.`
      : state === "expired"
        ? `This bill expired at ${clockTime(preview.expires_at)}.`
        : stop
          ? refusalNotice(stop)
          : null;

  return {
    confirmationId: preview.confirmation_id,
    replyId,
    restaurantName: preview.restaurant.name,
    cuisine: restaurantCuisine(messages, preview.restaurant.id),
    etaMinutes: preview.eta_minutes,
    expiresAt: preview.expires_at,
    items,
    subtotal: preview.breakdown.subtotal,
    gst: preview.breakdown.gst,
    deliveryFee: preview.breakdown.delivery_fee,
    total: preview.breakdown.total,
    paymentMethod: preview.payment_method,
    deliveryAddress: preview.delivery_address,
    limit: preview.limit_inr,
    needsSecondConfirmation: preview.needs_second_confirmation,
    checks: billChecks(preview, applied, facts),
    state,
    notice,
    orderId,
    trayChanged,
    justAsked: justAsked(messages, preview.confirmation_id),
  };
}

/** When the newest preview expires (ISO time), or null: the screen sets a timer for it. */
export function previewDeadline(messages: readonly UIMessage[]): string | null {
  let deadline: string | null = null;
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const call of toolCalls(message)) {
      deadline = resultOf<PreviewOutput>(call, "preview_order")?.expires_at ?? deadline;
    }
  }
  return deadline;
}

/**
 * What the bill's Yes sends to Genie: "yes, 234". Always with the amount, because the server
 * takes a bare "yes" only straight after Genie's message with the bill, and the button can
 * be pressed later.
 */
export function yesMessage(bill: Bill): string {
  return `yes, ${bill.total}`;
}

/** The box above the checks when the total is above the user's limit, or null. */
export function limitNotice(bill: Bill): string | null {
  if (!bill.needsSecondConfirmation) return null;
  if (bill.state === "second-ask") return `Above your ${rupees(bill.limit)} limit. Confirm the exact amount to place it.`;
  return `Above your ${rupees(bill.limit)} limit by ${rupees(bill.total - bill.limit)}. After your yes, Genie asks you to confirm the amount.`;
}
