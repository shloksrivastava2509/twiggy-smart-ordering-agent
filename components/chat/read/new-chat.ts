// "New chat" clears the chat on this device. The tray and an order on its way stay.

import type { UIMessage } from "ai";
import type { Order } from "@/lib/client/api";
import type { Bill } from "./bill";
import { isFinal } from "./order";
import { messageText } from "./text";

/**
 * What to ask before the chat is cleared, or null when nothing on the screen would be
 * missed. A bill that was ordered is not missed: its order holds the same items and total.
 */
export function newChatQuestion(bill: Bill | null, order: Order | null): string | null {
  const gone: string[] = [];
  if (bill && bill.state !== "placed") gone.push("the bill");
  if (order && isFinal(order.status)) gone.push("the finished order");
  if (gone.length === 0) return null;
  return `Start a new chat? This takes ${gone.join(" and ")} off the screen. Your tray stays.`;
}

/** The user's last words if Genie never answered them (the turn failed), or "". They go back in the text box. */
export function unansweredWords(messages: readonly UIMessage[]): string {
  const last = messages.at(-1);
  return last?.role === "user" ? messageText(last) : "";
}
