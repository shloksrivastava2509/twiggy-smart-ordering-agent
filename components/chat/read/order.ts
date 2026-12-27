// The order to track: the newest one the chat placed, tracked or cancelled.

import type { UIMessage } from "ai";
import { resultOf, toolCalls, type CancelOutput, type PlaceOutput, type TrackOutput } from "./tools";

export type OrderStatus = TrackOutput["status"];

/** The status words, as shown on the tracker (specs/chat.md 4.4). */
export const STATUS_WORD: Readonly<Record<OrderStatus, string>> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

/** No more changes come after these, so live updates stop. */
export function isFinal(status: OrderStatus): boolean {
  return status === "DELIVERED" || status === "CANCELLED";
}

/** The newest order the chat placed, tracked or cancelled, and the reply that did it. */
export function orderInMessages(messages: readonly UIMessage[]): { orderId: string; replyId: string } | null {
  let found: { orderId: string; replyId: string } | null = null;
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const call of toolCalls(message)) {
      const result =
        resultOf<PlaceOutput>(call, "place_order") ??
        resultOf<TrackOutput>(call, "track_order") ??
        resultOf<CancelOutput>(call, "cancel_order");
      if (result) found = { orderId: result.order_id, replyId: message.id };
    }
  }
  return found;
}
