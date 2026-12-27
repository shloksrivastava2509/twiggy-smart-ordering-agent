// Genie's agent loop (docs/plan.md section 2.8), shared by POST /api/chat and the
// eval script. One call is one user turn: it reads the session limits from every
// user message, trims the history, and lets the model call the guarded tools for
// up to 8 steps.

import { createGoogle } from "@ai-sdk/google";
import {
  APICallError,
  convertToModelMessages,
  isStepCount,
  jsonSchema,
  RetryError,
  StreamProviderError,
  streamText,
  tool,
  type LanguageModel,
  type ToolSet,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { readLlmConfig } from "@/lib/config";
import type { Db } from "@/lib/db/client";
import { safeErrorMessage } from "@/lib/db/safe-error";
import type { Ctx } from "@/lib/domain/context";
import { DomainError } from "@/lib/domain/errors";
import { getProfile } from "@/lib/domain/users";
import { getUsual } from "@/lib/domain/usual";
import { TOOLS, type Tool } from "@/lib/tools/registry";
import { askedInChat, createTurnState, runGuarded, type TurnState } from "./guards";
import { replyLanguage } from "./language";
import { buildSystemPrompt } from "./prompt";
import { historyFromMessages, messageText, readSessionLimits } from "./session";

/** Messages sent to the model. Older ones still count for the session limits. */
export const MODEL_HISTORY_MESSAGES = 20;
/** Model calls per turn: enough for search, menu, add, preview and a reply. */
export const MAX_STEPS = 8;
export const MAX_RETRIES = 2;

export type GenieInput = {
  db: Db;
  userId: string;
  /** The whole chat from the client, oldest first; the last one must be the user's. */
  messages: UIMessage[];
  /** For the eval or tests; by default Gemini from GEMINI_API_KEY and readLlmConfig. */
  model?: LanguageModel;
};

function defaultModel(): LanguageModel {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set.");
  return createGoogle({ apiKey })(readLlmConfig().model);
}

/**
 * The registry tools as AI SDK tools. Every call goes through runGuarded with the
 * same TurnState. The input is not validated here: Tool.run validates it and gives
 * the model a readable INVALID_INPUT error.
 */
function guardedTools(ctx: Ctx, state: TurnState, tools: readonly Tool[]): ToolSet {
  return Object.fromEntries(
    tools.map((t) => [
      t.name,
      tool({
        description: t.description,
        inputSchema: jsonSchema<Record<string, unknown>>(
          z.toJSONSchema(t.inputSchema, { target: "draft-7", io: "input" }) as Parameters<typeof jsonSchema>[0],
        ),
        execute: (input: Record<string, unknown>) => runGuarded(t, ctx, input, state),
      }),
    ]),
  );
}

/** The last messages, starting at a user message (a model conversation cannot start with a reply). */
function recentMessages(messages: UIMessage[]): UIMessage[] {
  const recent = messages.slice(-MODEL_HISTORY_MESSAGES);
  const firstUser = recent.findIndex((m) => m.role === "user");
  return firstUser === -1 ? [] : recent.slice(firstUser);
}

export type Turn = { state: TurnState; recent: UIMessage[] };

/**
 * Reads one request's chat: drops system messages (only the client could have
 * sent them), checks the last message is the user's, reads the session limits from
 * every user message, works out the reply language, then trims the history for the model.
 */
export function startTurn(messages: UIMessage[]): Turn {
  const chat = messages.filter((m) => m.role !== "system");
  const latest = chat.at(-1);
  if (!latest || latest.role !== "user" || messageText(latest) === "") {
    throw new DomainError("INVALID_INPUT", "The last message must be the user's text.", "Send the user's message last.");
  }
  const limits = readSessionLimits(historyFromMessages(chat));
  const language = replyLanguage(chat.filter((m) => m.role === "user").map(messageText));
  return { state: createTurnState(messageText(latest), limits, language, askedInChat(chat)), recent: recentMessages(chat) };
}

export async function createGenieStream({ db, userId, messages, model }: GenieInput) {
  const { state, recent } = startTurn(messages);
  const [profile, usual] = await Promise.all([getProfile(db, userId), getUsual(db, userId)]);

  return streamText({
    model: model ?? defaultModel(),
    instructions: buildSystemPrompt({ profile, usual, limits: state.limits, language: state.language }),
    messages: await convertToModelMessages(recent, { ignoreIncompleteToolCalls: true }),
    tools: guardedTools({ db, userId }, state, TOOLS),
    stopWhen: isStepCount(MAX_STEPS),
    maxRetries: MAX_RETRIES,
  });
}

function rootCause(error: unknown): unknown {
  return RetryError.isInstance(error) ? error.lastError : error;
}

/**
 * The HTTP status of a failed model call, or null if the error did not come from
 * the model service. A failure before the reply starts is an APICallError; one in
 * the middle of a streamed reply (e.g. Gemini's 503 "high demand") is a
 * StreamProviderError.
 */
function modelServiceStatus(error: unknown): number | null {
  if (APICallError.isInstance(error) || StreamProviderError.isInstance(error)) return error.statusCode ?? 0;
  return null;
}

/** The text the user sees when the model call fails. Details go to the server log only. */
export function describeGenieError(error: unknown): string {
  const cause = rootCause(error);
  const status = modelServiceStatus(cause);
  if (status === 429) {
    return "Genie is getting too many requests right now (the AI service's rate limit). Please wait a minute and try again.";
  }
  console.error("Genie failed:", safeErrorMessage(cause));
  if (status !== null) {
    return "Genie's AI service is busy or not responding right now. Please try again in a minute.";
  }
  return "Something went wrong on our side. Please try again.";
}
