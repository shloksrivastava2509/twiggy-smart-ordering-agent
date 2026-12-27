// What to show when a chat turn fails (specs/chat.md 5). useChat gives an Error: an
// HTTP failure carries the status code and our error body; a failure in the middle
// of the stream carries the route's own words (lib/genie/agent.ts describeGenieError),
// which are already written for the user.

import type { UIMessage } from "ai";
import { refusalCode, toolCalls, type ToolCall } from "./tools";

export const RATE_LIMITED_TEXT =
  "Genie is getting too many requests right now (the AI service's rate limit). Please wait a minute and try again.";
export const SERVER_TEXT = "Something went wrong on our side. Please try again.";
export const NETWORK_TEXT = "Could not reach Twiggy. Check your connection.";
export const TOO_LONG_TEXT = "This chat is too long for Genie to go on with. Start a new one: your tray stays as it is.";

/** A limit that opens again within this time is worth a Try again; the daily limit is not. */
const SOON_SECONDS = 120;

/**
 * login: the session ended, go and log in. retry: show the text with Try again.
 * later: show the text alone. new-chat: show the text with New chat.
 */
export type ChatProblem = { kind: "login" } | { kind: "retry" | "later" | "new-chat"; text: string };

type ErrorBody = { code?: unknown; message?: unknown; details?: { retry_after_seconds?: unknown } };

/** What is in our error body, {error: {...}}, or nothing if the body is not one. */
function readBody(body: unknown): ErrorBody {
  if (typeof body !== "string") return {};
  try {
    return (JSON.parse(body) as { error?: ErrorBody }).error ?? {};
  } catch {
    return {};
  }
}

/** Too many messages: the server's own limits say which (lib/domain/chat-limit.ts). Any other 429 gets the general words. */
function tooManyMessages({ code, message, details }: ErrorBody): ChatProblem {
  if (code !== "RATE_LIMITED" || typeof message !== "string") return { kind: "retry", text: RATE_LIMITED_TEXT };
  const wait = details?.retry_after_seconds;
  return { kind: typeof wait === "number" && wait > SOON_SECONDS ? "later" : "retry", text: message };
}

export function chatProblem(error: Error | undefined): ChatProblem | null {
  if (!error) return null;
  const { statusCode, responseBody } = error as Error & { statusCode?: number; responseBody?: unknown };
  if (statusCode === 401) return { kind: "login" };
  if (statusCode === 429) return tooManyMessages(readBody(responseBody));
  // The server refuses a chat only for its length (app/api/chat/route.ts); the other checks
  // there cannot fail for what this screen sends. The same chat would be refused again.
  if (statusCode === 400) return { kind: "new-chat", text: TOO_LONG_TEXT };
  if (typeof statusCode === "number") return { kind: "retry", text: SERVER_TEXT };
  // fetch() itself failed: offline, or the server is unreachable.
  if (error.name === "TypeError") return { kind: "retry", text: NETWORK_TEXT };
  return { kind: "retry", text: error.message || SERVER_TEXT };
}

/** What to do instead of Try again, by the tool that may have done something. */
const CHECK_ORDER = "Your order may have been placed. Ask Genie “Where is my order?” before you order again.";
const ORDER_PLACED = "Your order was placed.";
const NOT_PLACED = "Nothing was ordered. Send a new message to go on.";
const CHECK_CANCEL = "Your order may have been cancelled. Ask Genie “Where is my order?” to check.";
const CHECK_TRAY = "Your tray may have changed. Check it, then tell Genie what to do next.";

/** The words for one tool call, or null if it changed nothing. */
function mayHaveChanged(call: ToolCall): string | null {
  const refused = call.status === "done" && refusalCode(call.output) !== null;
  if (call.name === "place_order") return refused ? NOT_PLACED : call.status === "done" ? ORDER_PLACED : CHECK_ORDER;
  if (refused) return null;
  if (call.name === "cancel_order") return CHECK_CANCEL;
  return call.name === "add_to_cart" ? CHECK_TRAY : null;
}

/**
 * What the user can do when the failed turn must not be sent again, or null if Try again
 * is safe. Trying again removes Genie's unfinished reply and runs the turn once more, so it
 * is not offered when that reply holds a place_order, or a change to the tray or to an
 * order that worked or whose answer never came.
 */
export function insteadOfRetry(lastReply: UIMessage | null): string | null {
  if (lastReply?.role !== "assistant") return null;
  const calls = toolCalls(lastReply);
  const order = calls.find((call) => call.name === "place_order"); // it matters more than any other change
  if (order) return mayHaveChanged(order);
  return calls.map(mayHaveChanged).findLast((words) => words !== null) ?? null;
}

/** What the chat shows for a failed turn: the words, what to do when it must not be sent again, and one button at most. */
export type ReplyProblem = { text: string; instead: string | null; button: "retry" | "new-chat" | null };

/** `last`: the chat's last message. `waiting`: another message waits for the connection, so there is no Try again. */
export function replyProblem(problem: ChatProblem | null, last: UIMessage | null, waiting: boolean): ReplyProblem | null {
  if (!problem || problem.kind === "login") return null;
  const { kind, text } = problem;
  if (kind === "new-chat") return { text, instead: null, button: kind };
  const instead = insteadOfRetry(last);
  return { text, instead, button: kind === "retry" && !instead && !waiting ? kind : null };
}
