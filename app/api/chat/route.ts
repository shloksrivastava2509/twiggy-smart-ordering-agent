// POST /api/chat: one Genie turn, streamed (docs/plan.md section 2.8).
// Body: { messages: UIMessage[] } from useChat, the whole chat, oldest first.
// The user comes from the session cookie, never from the body.

import { createUIMessageStreamResponse, safeValidateUIMessages, toUIMessageStream, type UIMessage } from "ai";
import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { checkChatLimit } from "@/lib/domain/chat-limit";
import { DomainError } from "@/lib/domain/errors";
import { createGenieStream, describeGenieError } from "@/lib/genie/agent";
import { amountQuestion, fixedReply } from "@/lib/genie/ask-amount";
import { messageText } from "@/lib/genie/session";
import { errorResponse } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";

export const maxDuration = 120;

/** Limits on what a client may send. Tool results make the history long, so the body limit is generous. */
const MAX_BODY_CHARS = 1_000_000;
const MAX_MESSAGES = 200;
const MAX_USER_MESSAGE_CHARS = 2000;

function invalid(message: string): DomainError {
  return new DomainError("INVALID_INPUT", message, "Send a shorter chat or start a new one.");
}

/** The chat from the body, checked: valid UI messages, within the limits. */
async function readChat(req: NextRequest): Promise<UIMessage[]> {
  const text = await req.text();
  if (text.length > MAX_BODY_CHARS) throw invalid("The chat is too long.");

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new DomainError("INVALID_INPUT", "The request body must be valid JSON.", "Send a JSON object.");
  }
  const raw = typeof body === "object" && body !== null ? (body as { messages?: unknown }).messages : undefined;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MESSAGES) {
    throw invalid(`messages must be a list of 1 to ${MAX_MESSAGES} chat messages.`);
  }

  const result = await safeValidateUIMessages({ messages: raw });
  if (!result.success) throw invalid("messages are not valid chat messages.");

  const tooLong = result.data.some((m) => m.role === "user" && messageText(m).length > MAX_USER_MESSAGE_CHARS);
  if (tooLong) throw invalid(`Each message can be at most ${MAX_USER_MESSAGE_CHARS} characters.`);
  return result.data;
}

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    const messages = await readChat(req);
    await checkChatLimit(db, userId); // before the model is called, which is what costs quota
    const question = amountQuestion(messages);
    if (question) return createUIMessageStreamResponse({ stream: fixedReply(question) });
    const result = await createGenieStream({ db, userId, messages });
    return createUIMessageStreamResponse({
      // redactToolErrors: false keeps tool error text as the model saw it; onError handles model failures.
      stream: toUIMessageStream({ stream: result.stream, onError: describeGenieError, redactToolErrors: false }),
    });
  } catch (err) {
    return errorResponse(err);
  }
}
