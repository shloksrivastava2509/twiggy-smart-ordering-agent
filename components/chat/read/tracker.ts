// What the order tracker shows, from the order's status (specs/chat.md 4.4).

import type { Order } from "@/lib/client/api";
import { clockTime, paymentWord, rupees } from "./format";
import { STATUS_WORD, type OrderStatus } from "./order";

/** The five steps of an order that is not cancelled, in order. */
export const STEPS: readonly OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

/** One bar: its word, its time ("12:42", or "~12:44" if still to come), done, and current. */
export type Segment = { label: string; time: string; done: boolean; current: boolean };

/** open: the button with the seconds left. closed: the line saying when cancelling closed. */
export type CancelState = { kind: "open"; secondsLeft: number } | { kind: "closed"; at: string } | null;

export type TrackerView = {
  word: string;
  cancelled: boolean;
  segments: Segment[];
  /** "₹269 · cash on delivery. Pav Bhaji, Pani Puri (Special)." */
  summary: string;
  cancel: CancelState;
  /** When it was cancelled, as a clock time, or null. */
  cancelledAt: string | null;
};

export function trackerView(order: Order, now: number): TrackerView {
  const cancelled = order.status === "CANCELLED";
  const segments = STEPS.map((status) => {
    const entry = order.timeline.find((e) => e.status === status);
    const done = entry?.reached ?? false;
    const time = entry ? `${done ? "" : "~"}${clockTime(entry.at, true)}` : "";
    // A cancelled order keeps the times it reached; the steps it never reached have none.
    return { label: STATUS_WORD[status], time: cancelled && !done ? "" : time, done: done && !cancelled, current: status === order.status };
  });

  const names = order.items.map((item) => (item.quantity > 1 ? `${item.name} × ${item.quantity}` : item.name)).join(", ");
  const summary = `${rupees(order.breakdown.total)} · ${paymentWord(order.payment_method).toLowerCase()}.${names ? ` ${names}.` : ""}`;

  const cancelEntry = order.timeline.find((e) => e.status === "CANCELLED");
  return {
    word: STATUS_WORD[order.status],
    cancelled,
    segments,
    summary,
    cancel: cancelled ? null : cancelState(order, now),
    cancelledAt: cancelEntry ? clockTime(cancelEntry.at) : null,
  };
}

function cancelState(order: Order, now: number): CancelState {
  const secondsLeft = Math.ceil((Date.parse(order.cancel_deadline) - now) / 1000);
  if (order.can_cancel && secondsLeft > 0) return { kind: "open", secondsLeft };
  return { kind: "closed", at: clockTime(order.cancel_deadline) };
}
