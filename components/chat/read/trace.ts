// "What Genie did": one plain row per tool call (specs/chat.md 4.1). The label and
// result are written for the user; the call line shows the tool and its arguments.
// A refusal's own message and next_step are written for the AI, so they are never
// shown: the row's words come from its code instead.

import type { UIMessage } from "ai";
import { count, paymentWord, rupees } from "./format";
import { STATUS_WORD } from "./order";
import {
  refusalCode,
  toolCalls,
  type CancelOutput,
  type CartOutput,
  type MenuOutput,
  type PlaceOutput,
  type PreviewOutput,
  type SearchOutput,
  type ToolCall,
  type TrackOutput,
} from "./tools";

/** ok: done. block: refused or found nothing. running: no result yet. */
export type TraceRow = { id: string; status: "running" | "ok" | "block"; label: string; result: string; call: string };

const RUNNING: Readonly<Record<string, string>> = {
  search_restaurants: "Searching restaurants…",
  get_menu: "Opening the menu…",
  add_to_cart: "Changing your tray…",
  view_cart: "Checking your tray…",
  preview_order: "Preparing your bill…",
  place_order: "Placing your order…",
  track_order: "Checking your order…",
  cancel_order: "Cancelling your order…",
};

/** Refusals in the user's words, by code. */
const REFUSED: Readonly<Record<string, { label: string; result: string }>> = {
  SECOND_CONFIRMATION_REQUIRED: { label: "Not placed yet: needs a second yes", result: "The total is above your limit." },
  SECOND_CONFIRMATION_MISMATCH: { label: "Not placed: the amount did not match", result: "Confirm the exact total." },
  GENIE_WAIT_FOR_USER: { label: "Waited for your yes", result: "Nothing is ordered without your yes." },
  CANNOT_CANCEL: { label: "Could not cancel", result: "The kitchen has started. Cancelling closes when preparing starts." },
  ALREADY_CANCELLED: { label: "Already cancelled", result: "Nothing to pay." },
  ALLERGEN_CONFLICT: { label: "Blocked: one of your allergies", result: "Genie will not order a dish that lists it." },
  UNVERIFIABLE_ALLERGEN_RISK: { label: "Blocked: an allergy we can't check", result: "The menu does not say whether it is in this dish." },
  DIET_CONFLICT: { label: "Blocked: not in your diet", result: "Genie will not order it." },
  CART_HAS_OTHER_RESTAURANT: { label: "Not added: tray has another restaurant", result: "One restaurant per order." },
  QUANTITY_LIMIT: { label: "Not added: too many", result: "At most 20 of one dish per order." },
  CART_EMPTY: { label: "No bill: the tray is empty", result: "Add a dish first." },
  BUDGET_EXCEEDED: { label: "No bill: over your budget", result: "The total is above your limit." },
  BUDGET_STRICT_EXCEEDED: { label: "No bill: over your budget", result: "You asked to keep strictly under it." },
  CART_CHANGED: { label: "Not placed: the bill was out of date", result: "The tray or the address changed after it." },
  CONFIRMATION_EXPIRED: { label: "Not placed: the bill expired", result: "A bill is valid for 10 minutes." },
  CONFIRMATION_ALREADY_USED: { label: "Not placed again", result: "That bill was already ordered." },
  CONFIRMATION_NOT_FOUND: { label: "Not placed: no such bill", result: "A new bill is needed." },
  RESTAURANT_CLOSED: { label: "Restaurant closed", result: "It is not taking orders now." },
  OTHER_CITY: { label: "Restaurant in another city", result: "Genie orders from your city only." },
  RESTAURANT_NOT_FOUND: { label: "Restaurant not found", result: "" },
  DISH_NOT_FOUND: { label: "Dish not found", result: "" },
  ORDER_NOT_FOUND: { label: "Order not found", result: "" },
  NO_ORDERS: { label: "No orders yet", result: "" },
};

/** A refusal in the user's words: { label, result }. Unknown codes get a plain "Not done". */
export function refusalWords(code: string): { label: string; result: string } {
  return REFUSED[code] ?? { label: "Not done", result: "" };
}

/** The same words as one sentence, for the bill: "Restaurant closed. It is not taking orders now." */
export function refusalSentence(code: string): string {
  const { label, result } = refusalWords(code);
  return result ? `${label}. ${result}` : `${label}.`;
}

/**
 * "add_to_cart D1702 × 1", "search_restaurants “paneer” · veg_only · min_spice 3 · avoid peanut".
 * Ids and the quantity come first; other arguments follow, separated by dots. The long
 * confirmation id is left out.
 */
export function callLine(call: ToolCall): string {
  const head: string[] = [call.name];
  const rest: string[] = [];
  for (const [key, value] of Object.entries(call.input)) {
    if (value === undefined || value === null || value === false || key === "confirmation_id") continue;
    if (key === "restaurant_id" || key === "dish_id" || key === "order_id") head.push(String(value));
    else if (key === "quantity") head.push(`× ${String(value)}`);
    else if (key === "query") rest.push(`“${String(value)}”`);
    else if (key === "avoid_allergens" && Array.isArray(value)) rest.push(`avoid ${value.join(", ")}`);
    else if (Array.isArray(value)) rest.push(`${key} ${value.join(", ")}`);
    else if (value === true) rest.push(key);
    else rest.push(`${key} ${String(value)}`);
  }
  const code = call.status === "done" ? refusalCode(call.output) : null;
  const line = rest.length > 0 ? `${head.join(" ")} ${rest.join(" · ")}` : head.join(" ");
  return code ? `${line} → ${code}` : line;
}

/** "100 dishes matched · 4 open · 68 fit your diet · 0 without your allergens", up to the step that left none. */
export function funnelText(funnel: SearchOutput["funnel"]): string {
  const steps: [number, string][] = [
    [funnel.matched_query, "matched"],
    [funnel.open, "open"],
    [funnel.diet_ok, "fit your diet"],
    [funnel.allergen_ok, "without your allergens"],
    [funnel.budget_ok, "in budget"],
    [funnel.eta_ok, "in time"],
  ];
  const parts: string[] = [];
  for (const [n, words] of steps) {
    parts.push(parts.length === 0 ? `${n} ${n === 1 ? "dish" : "dishes"} ${words}` : `${n} ${words}`);
    if (n === 0) break;
  }
  return parts.join(" · ");
}

function searchRow(call: ToolCall, out: SearchOutput): Omit<TraceRow, "id" | "call"> {
  const query = typeof call.input.query === "string" ? `“${call.input.query}”` : null;
  const cuisine = typeof call.input.cuisine === "string" ? call.input.cuisine : null;
  const label = `Searched ${query ?? cuisine ?? "restaurants"} in ${out.city}`;
  const where = `${out.restaurants.length === 1 ? "1 restaurant" : `${out.restaurants.length} restaurants`}`;
  if (out.match_quality === "none" || out.total_matches === 0) {
    const other = out.total_matches > 0 ? ` · ${out.total_matches} other dishes at ${where}` : "";
    return { status: "block", label, result: funnelText(out.funnel) + other };
  }
  const what = out.match_quality === "partial" ? "close matches" : out.total_matches === 1 ? "dish" : "dishes";
  return { status: "ok", label, result: `${out.total_matches} ${what} at ${where} fit` };
}

function cartRow(call: ToolCall, out: CartOutput): Omit<TraceRow, "id" | "call"> {
  const items = out.items.reduce((n, item) => n + item.quantity, 0);
  const tray = items === 0 ? "Tray: empty" : `Tray: ${count(items, "item")}, ${rupees(out.breakdown?.subtotal ?? 0)}`;
  if (call.name === "view_cart") return { status: "ok", label: "Checked your tray", result: tray };
  const dishId = call.input.dish_id;
  const name = out.items.find((item) => item.dish_id === dishId)?.name ?? "a dish";
  const quantity = typeof call.input.quantity === "number" ? call.input.quantity : 1;
  const label =
    call.input.mode === "set"
      ? quantity === 0
        ? `Removed ${name}`
        : `Set ${name} to ${quantity}`
      : `Added ${quantity > 1 ? `${quantity} × ` : ""}${name}`;
  return { status: "ok", label, result: tray };
}

function doneRow(call: ToolCall): Omit<TraceRow, "id" | "call"> {
  const out = call.output;
  switch (call.name) {
    case "search_restaurants":
      return searchRow(call, out as SearchOutput);
    case "get_menu": {
      const menu = out as MenuOutput;
      const fit = menu.dishes.filter((d) => d.allowed).length;
      if (!menu.restaurant.orderable) return { status: "block", label: `Opened ${menu.restaurant.name}’s menu`, result: "Not taking orders now" };
      return { status: "ok", label: `Opened ${menu.restaurant.name}’s menu`, result: `${fit} of ${menu.dishes.length} dishes fit you` };
    }
    case "add_to_cart":
    case "view_cart":
      return cartRow(call, out as CartOutput);
    case "preview_order": {
      const bill = out as PreviewOutput;
      const minutes = Math.round(bill.expires_in_seconds / 60);
      const result = bill.needs_second_confirmation
        ? `${rupees(bill.breakdown.total)} total. Above your ${rupees(bill.limit_inr)} limit, so it needs a second yes`
        : `${rupees(bill.breakdown.total)} total, valid for ${minutes} minutes`;
      return { status: "ok", label: "Prepared your order preview", result };
    }
    case "place_order": {
      const order = out as PlaceOutput;
      return { status: "ok", label: "Placed your order", result: `${order.order_id} · ${rupees(order.breakdown.total)} · ${paymentWord(order.payment_method).toLowerCase()}` };
    }
    case "track_order": {
      const order = out as TrackOutput;
      return { status: "ok", label: "Checked your order", result: `${order.order_id} · ${STATUS_WORD[order.status].toLowerCase()}` };
    }
    case "cancel_order":
      return { status: "ok", label: "Cancelled your order", result: `${(out as CancelOutput).order_id} · nothing to pay` };
    default:
      return { status: "ok", label: call.name, result: "" };
  }
}

/** The trace rows for one of Genie's replies. */
export function traceRows(message: UIMessage): TraceRow[] {
  return toolCalls(message).map((call) => {
    const base = { id: call.id, call: callLine(call) };
    if (call.status === "running") return { ...base, status: "running", label: RUNNING[call.name] ?? `${call.name}…`, result: "" };
    if (call.status === "failed") return { ...base, status: "block", label: "This step failed", result: "Something went wrong on our side." };
    const code = refusalCode(call.output);
    if (code) {
      return { ...base, status: "block", ...refusalWords(code) };
    }
    return { ...base, ...doneRow(call) };
  });
}
