// "theme song ke andar" (misheard "teen sau ke andar") sets a price limit, but its number is
// lost. Genie must ask for it, not ignore it. The question comes from code, without the
// model: told to ask in the prompt, the model searched anyway, and with its tools taken
// away it once answered nothing. The user's next bare amount becomes the budget (session.ts).

import { createUIMessageStream, type UIMessage } from "ai";
import { hasUnclearAmount } from "@/lib/domain/stated-limits";
import { startTurn } from "./agent";
import type { ReplyLanguage } from "./language";

export const AMOUNT_QUESTION: Readonly<Record<ReplyLanguage, string>> = {
  English: "Sorry, I didn't catch the amount. What is your budget? For example, 300 rupees.",
  Hinglish: "Sorry, amount samajh nahi aaya. Aapka budget kitna hai? Jaise 300 rupees.",
  Hindi: "माफ़ कीजिए, रकम समझ नहीं आई। आपका बजट कितना है? जैसे 300 रुपये।",
};

/** The question to ask if the latest message has a price limit without a readable number, else null. */
export function amountQuestion(messages: UIMessage[]): string | null {
  const { state } = startTurn(messages);
  return hasUnclearAmount(state.latestUserText) ? AMOUNT_QUESTION[state.language] : null;
}

/** A whole reply made of this text, streamed the way the model's replies are. */
export function fixedReply(text: string) {
  return createUIMessageStream({
    execute: ({ writer }) => {
      writer.write({ type: "text-start", id: "ask" });
      writer.write({ type: "text-delta", id: "ask", delta: text });
      writer.write({ type: "text-end", id: "ask" });
    },
  });
}
