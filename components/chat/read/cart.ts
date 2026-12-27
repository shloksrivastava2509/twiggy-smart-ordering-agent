// The tray: what it holds and what it says (specs/chat.md 4.3).

import type { Cart } from "@/lib/client/api";
import { canSayYes, type Bill } from "./bill";

/** At most this many of one dish per order (lib/config.ts MAX_QUANTITY_PER_LINE; a test keeps them equal). */
export const MAX_QUANTITY = 20;

/** The words for a quantity limit refusal. */
export const QUANTITY_LIMIT_TEXT = `At most ${MAX_QUANTITY} of one dish per order.`;

/** How many portions the tray holds. */
export function itemCount(cart: Cart): number {
  return cart.items.reduce((n, item) => n + item.quantity, 0);
}

/** True if the tray holds this dish. */
export function inCart(cart: Cart | null, dishId: string): boolean {
  return cart?.items.some((item) => item.dish_id === dishId) ?? false;
}

/**
 * The tray's state line: waiting for the yes on a bill that still stands, ordered, or not
 * yet. Dishes added after an order was placed are a new tray, not ordered yet.
 */
export function trayState(bill: Bill | null): "waiting" | "ordered" | "not-ordered" {
  if (bill && canSayYes(bill)) return "waiting";
  if (bill?.state === "placed" && !bill.trayChanged) return "ordered";
  return "not-ordered";
}

export const TRAY_STATE_TEXT = { waiting: "Waiting for your yes", ordered: "Ordered", "not-ordered": "Not ordered yet" } as const;
