// Which results each reply shows, and which reply's results are on the board.
// A reply can show picks (its own search), the bill (if it made the current bill) and
// the tracker (if it placed, tracked or cancelled the tracked order). On a phone these
// sit under the reply; on a laptop the newest reply with results fills the board.

import type { UIMessage } from "ai";
import type { Bill } from "./bill";
import { picksIn, type Picks } from "./picks";

export type ReplyResults = { picks: Picks | null; bill: boolean; order: boolean };

export function replyResults(message: UIMessage, bill: Bill | null, orderReplyId: string | null): ReplyResults {
  return {
    picks: message.role === "assistant" ? picksIn(message) : null,
    bill: bill?.replyId === message.id,
    order: orderReplyId === message.id,
  };
}

export function hasResults(results: ReplyResults): boolean {
  return results.picks !== null || results.bill || results.order;
}

/** The newest reply that has results, or null: the board shows that reply's results. */
export function boardReplyId(messages: readonly UIMessage[], bill: Bill | null, orderReplyId: string | null): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role === "assistant" && hasResults(replyResults(message, bill, orderReplyId))) return message.id;
  }
  return null;
}

/** The greeting is not a message; a tracker restored on load sits under it. */
export const GREETING_ID = "greeting";

/** One row of the conversation: the user's message, or Genie's reply to it. */
export type Row =
  | { kind: "user"; key: string; message: UIMessage }
  | { kind: "genie"; key: string; message: UIMessage | null; answers: UIMessage | null };

/**
 * The conversation as rows. A reply's key is the message it answers, so the reply that
 * is still being written (no message yet) and the finished reply are the same element.
 * `pending`: Genie is working on the last user message, or failed to answer it.
 */
export function conversationRows(messages: readonly UIMessage[], pending: boolean): Row[] {
  const rows: Row[] = [];
  const usedKeys = new Set<string>();
  let lastUser: UIMessage | null = null;
  for (const message of messages) {
    if (message.role === "user") {
      rows.push({ kind: "user", key: message.id, message });
      lastUser = message;
    } else if (message.role === "assistant") {
      const key = lastUser && !usedKeys.has(`reply-${lastUser.id}`) ? `reply-${lastUser.id}` : message.id;
      usedKeys.add(key);
      rows.push({ kind: "genie", key, message, answers: lastUser });
    }
  }
  const last = messages.at(-1);
  if (pending && last?.role === "user") rows.push({ kind: "genie", key: `reply-${last.id}`, message: null, answers: last });
  return rows;
}
