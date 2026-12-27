"use client";

// A pretend useChat: the same names and the same order of statuses, with replies written
// here instead of by the AI service. A bill reply carries the tool results the real route
// sends, so the yes hold sees a waiting bill as it does in the chat.

import type { ChatStatus, UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import { needsYesHold, previewPending, type PendingBill } from "@/components/voice/voice-text";

export const REPLIES = {
  answer: "An answer",
  bill: "A bill for ₹269",
  bigBill: "A bill for ₹2,424 (above ₹2,000)",
  fails: "The reply fails",
} as const;

export type Reply = keyof typeof REPLIES;

export const BUDGET_INR = 2000;

let count = 0;
const newId = () => `m${++count}`;

function message(role: UIMessage["role"], text: string, tools: unknown[] = []): UIMessage {
  return { id: newId(), role, parts: [...tools, { type: "text", text }] } as UIMessage;
}

function toolResult(name: string, output: unknown, input: object = {}) {
  return { type: `tool-${name}`, toolCallId: newId(), state: "output-available", input, output };
}

function billFor(total: number): UIMessage {
  const preview = toolResult("preview_order", { confirmation_id: `cnf_${total}`, breakdown: { total } });
  return message("assistant", `The total is ₹${total.toLocaleString("en-IN")}, all in. Shall I place it?`, [preview]);
}

/** A bill above the budget is placed only after Genie asked for its amount, as on the real server. */
function canPlace(messages: readonly UIMessage[], bill: PendingBill): boolean {
  return bill.total <= BUDGET_INR || JSON.stringify(messages).includes("SECOND_CONFIRMATION_REQUIRED");
}

/** Genie's answer to a yes: placed, or asked for the amount first. */
function answerYes(messages: readonly UIMessage[], bill: PendingBill): UIMessage {
  if (!canPlace(messages, bill)) {
    const refused = toolResult("place_order", { error: { code: "SECOND_CONFIRMATION_REQUIRED" } }, { confirmation_id: bill.confirmationId });
    return message("assistant", `That’s ₹${bill.total.toLocaleString("en-IN")}, above your ₹2,000 limit. Say ‘yes, ${bill.total}’ to confirm.`, [refused]);
  }
  const placed = toolResult("place_order", { order_id: newId(), status: "PLACED" });
  return message("assistant", "Ordered. It arrives in about 24 minutes.", [placed]);
}

function answer(messages: readonly UIMessage[], reply: Reply): UIMessage {
  const said = messages.at(-1)?.parts.map((part) => (part.type === "text" ? part.text : "")).join(" ") ?? "";
  const bill = previewPending(messages.slice(0, -1)); // as it was before these words
  if (bill && needsYesHold(said, bill)) return answerYes(messages, bill);
  if (reply === "bill") return billFor(269);
  if (reply === "bigBill") return billFor(2424);
  return message("assistant", "Here are 3 spicy veg picks under ₹300. Pav Bhaji is ₹150, all in, and takes 19 minutes.");
}

export function useFakeChat(reply: Reply) {
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [status, setStatus] = useState<ChatStatus>("ready");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const ask = useCallback(
    (asked: UIMessage[]) => {
      setMessages(asked);
      setStatus("submitted");
      timers.current = [
        setTimeout(() => setStatus("streaming"), 600),
        setTimeout(() => {
          if (reply === "fails") return setStatus("error");
          setMessages([...asked, answer(asked, reply)]);
          setStatus("ready");
        }, 2600),
      ];
    },
    [reply],
  );

  const sendMessage = useCallback(({ text }: { text: string }) => ask([...messages, message("user", text)]), [ask, messages]);
  const regenerate = useCallback(() => ask(messages), [ask, messages]);
  const bill = previewPending(messages);
  return { messages, status, sendMessage, regenerate, yesCanPlace: bill !== null && canPlace(messages, bill) };
}
