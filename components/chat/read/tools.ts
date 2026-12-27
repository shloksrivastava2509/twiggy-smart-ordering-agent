// The tool calls inside Genie's chat messages, as useChat holds them. Every file in
// this folder turns chat messages into screen data; they are pure, so they are tested
// in node (tests/unit/chat-*.test.ts).
//
// The output types come from the tool schemas with `import type`, so nothing from the
// server reaches the browser. They describe a successful result; a refusal is
// { error: {...} } instead (lib/genie/guards.ts), so every reader checks for it first.

import { getToolName, isToolUIPart, type UIMessage } from "ai";
import type { z } from "zod";
import type * as Schemas from "@/lib/tools/schemas";

export type SearchOutput = z.output<typeof Schemas.searchRestaurantsOutput>;
export type SearchInput = z.input<typeof Schemas.searchRestaurantsInput>;
export type MenuOutput = z.output<typeof Schemas.getMenuOutput>;
export type CartOutput = z.output<typeof Schemas.cartOutput>;
export type AddToCartToolInput = z.input<typeof Schemas.addToCartInput>;
export type PreviewOutput = z.output<typeof Schemas.previewOrderOutput>;
export type PlaceOutput = z.output<typeof Schemas.placeOrderOutput>;
export type TrackOutput = z.output<typeof Schemas.trackOrderOutput>;
export type CancelOutput = z.output<typeof Schemas.cancelOrderOutput>;
export type Applied = SearchOutput["applied"] | CartOutput["applied"];

/** A refusal from a tool: the guard or the domain said no. `next_step` is for the AI, never shown. */
export type Refusal = { error: { code: string; message: string } };

/** One tool call. `running`: no result yet. `failed`: the tool threw (not a refusal). */
export type ToolCall = {
  id: string;
  name: string;
  status: "running" | "done" | "failed";
  input: Record<string, unknown>;
  output: unknown;
};

/** The tool calls in one message, in order. */
export function toolCalls(message: UIMessage): ToolCall[] {
  const calls: ToolCall[] = [];
  for (const part of message.parts) {
    if (!isToolUIPart(part)) continue;
    const status = part.state === "output-available" ? "done" : part.state === "output-error" ? "failed" : "running";
    const input = typeof part.input === "object" && part.input !== null ? (part.input as Record<string, unknown>) : {};
    calls.push({ id: part.toolCallId, name: getToolName(part), status, input, output: part.output });
  }
  return calls;
}

/** The refusal's code, or null if the output is a real result. */
export function refusalCode(output: unknown): string | null {
  const code = (output as Partial<Refusal> | null)?.error?.code;
  return typeof code === "string" ? code : null;
}

/** The result of a finished call to `name`, or null for a running, failed or refused call. */
export function resultOf<T>(call: ToolCall, name: string): T | null {
  if (call.name !== name || call.status !== "done" || refusalCode(call.output) !== null) return null;
  return call.output as T;
}

/** Every finished, successful result of `name` in the chat, oldest first. */
export function allResults<T>(messages: readonly UIMessage[], name: string): T[] {
  const results: T[] = [];
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const call of toolCalls(message)) {
      const result = resultOf<T>(call, name);
      if (result) results.push(result);
    }
  }
  return results;
}
