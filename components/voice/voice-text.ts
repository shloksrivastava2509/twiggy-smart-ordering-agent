// Text helpers for Genie's voice mode (docs/design/genie-voice-plan.md section 4.1).
// They read the chat as useChat holds it in the browser: UIMessage objects whose
// tool parts carry each tool's output. Pure functions, so they run in node tests.

import { getToolName, isTextUIPart, isToolUIPart, type UIMessage } from "ai";
import { amountsInYes, isAffirmative } from "@/lib/genie/affirm";

/** A bill the user has been shown and not yet ordered. `justAsked`: see justAsked() below. */
export type PendingBill = { confirmationId: string; total: number; justAsked: boolean };

/** The tool results in a message, in order, with the tool's name. Calls still running are skipped. */
function toolResults(message: UIMessage): { name: string; input: unknown; output: unknown }[] {
  const results: { name: string; input: unknown; output: unknown }[] = [];
  for (const part of message.parts) {
    if (isToolUIPart(part) && part.state === "output-available") {
      results.push({ name: getToolName(part), input: part.input, output: part.output });
    }
  }
  return results;
}

/**
 * The bill from a successful preview_order, or null. A refused preview (for example
 * over budget) returns { error: ... } and has no confirmation_id, so it is no bill.
 */
function billFromPreview(output: unknown): { confirmationId: string; total: number } | null {
  const preview = output as { confirmation_id?: unknown; breakdown?: { total?: unknown } } | null;
  const id = preview?.confirmation_id;
  const total = preview?.breakdown?.total;
  return typeof id === "string" && typeof total === "number" ? { confirmationId: id, total } : null;
}

/**
 * True if place_order placed an order. A refusal, including the one that asks for a
 * second confirmation above the limit, returns { error: ... } and has no order_id.
 */
function orderWasPlaced(output: unknown): boolean {
  return typeof (output as { order_id?: unknown } | null)?.order_id === "string";
}

/** The refusals of place_order after which Genie asks the user to confirm the amount. */
const SECOND_ASKS = new Set(["SECOND_CONFIRMATION_REQUIRED", "SECOND_CONFIRMATION_MISMATCH"]);

/** True if this result is place_order asking for a second yes to the bill. */
function isSecondAsk(input: unknown, output: unknown, confirmationId: string): boolean {
  const asked = (input as { confirmation_id?: unknown } | null)?.confirmation_id;
  const code = (output as { error?: { code?: unknown } } | null)?.error?.code;
  return asked === confirmationId && SECOND_ASKS.has(String(code));
}

/**
 * True if the newest message is Genie's and shows this bill, or asks for its second yes.
 * Only then does the server take a bare "yes" as a yes to the order: after any other
 * message it may answer something else ("something milder?"). The server's rule is
 * askedInChat in lib/genie/guards.ts; a test compares the two.
 */
export function justAsked(messages: readonly UIMessage[], confirmationId: string): boolean {
  const newest = messages.at(-1);
  if (newest?.role !== "assistant") return false;
  return toolResults(newest).some(({ name, input, output }) => {
    if (name === "preview_order") return billFromPreview(output)?.confirmationId === confirmationId;
    return name === "place_order" && isSecondAsk(input, output, confirmationId);
  });
}

/**
 * The bill waiting for the user's yes: the newest preview with a confirmation id that
 * no successful place_order came after. A refused or failed preview is skipped, and a
 * refused place_order (such as the second-confirmation ask) leaves the bill waiting.
 */
export function previewPending(messages: readonly UIMessage[]): PendingBill | null {
  let pending: ReturnType<typeof billFromPreview> = null;
  for (const message of messages) {
    if (message.role !== "assistant") continue; // only Genie's messages have tool results
    for (const { name, output } of toolResults(message)) {
      if (name === "preview_order") pending = billFromPreview(output) ?? pending;
      if (name === "place_order" && orderWasPlaced(output)) pending = null;
    }
  }
  return pending && { ...pending, justAsked: justAsked(messages, pending.confirmationId) };
}

/**
 * True if a spoken message must wait in the yes hold before it is sent: a bill is
 * waiting, and the server would read the words as a yes to it. This is the server's
 * own test (guard (b) in lib/genie/guards.ts): a yes with the bill's total at any time,
 * or a bare yes to Genie's newest message, if that is the one that asked. Any other yes
 * is sent as it is: the server does not take it as a yes to this bill.
 */
export function needsYesHold(transcript: string, pending: PendingBill | null): boolean {
  if (pending === null) return false;
  if (isAffirmative(transcript)) return pending.justAsked;
  const amounts = amountsInYes(transcript);
  return amounts !== null && amounts.every((amount) => amount === pending.total);
}

/** Markdown marks that should not be read aloud: emphasis, code and strikethrough. */
const INLINE_MARKS = /[*_`~]/g;
/** Marks at the start of a line: headings, quotes and bullets. Numbered lists keep their numbers. */
const LINE_MARKS = /^\s*(#{1,6}|>|[-+*])\s+/;
/** A line that already ends a sentence, so no full stop is added. "।" is the Hindi full stop. */
const ENDS_SENTENCE = /[.!?।:;,]$/;

/** "[Pav Bhaji](https://…)" becomes "Pav Bhaji". */
function dropLinks(text: string): string {
  return text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
}

/**
 * "₹2,150" becomes "2150 rupees": the voice then reads a number, not a symbol. A comma
 * counts only between digits, so the one in "₹2,150, above" stays as a pause.
 */
function readRupees(text: string): string {
  return text.replace(/₹\s?(\d+(?:,\d+)*(?:\.\d+)?)/g, (_, amount: string) => `${amount.replace(/,/g, "")} rupees`);
}

/**
 * The words of a Genie reply to read aloud: its text parts only (tool results are
 * shown on screen, not read), without markdown, with rupee amounts as words. Each
 * line ends with a full stop so the voice pauses between lines.
 */
export function speakable(message: UIMessage): string {
  const text = message.parts.filter(isTextUIPart).map((part) => part.text).join("\n");
  const lines = readRupees(dropLinks(text))
    .split("\n")
    .map((line) => line.replace(LINE_MARKS, "").replace(INLINE_MARKS, "").replace(/\|/g, " ").trim())
    .filter((line) => line !== "")
    .map((line) => (ENDS_SENTENCE.test(line) ? line : `${line}.`));
  return lines.join(" ").replace(/\s+/g, " ");
}
