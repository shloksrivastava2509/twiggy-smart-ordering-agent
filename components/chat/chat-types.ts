// Types shared by the chat screen's parts.

import type { UIMessage } from "ai";
import type { Diet } from "@/lib/domain/diet";

/** The little the chat screen needs from the profile, read on the server by app/chat/page.tsx. */
export type ChatProfile = {
  id: string;
  name: string | null;
  city: string;
  addressLine: string | null;
  diet: Diet;
  allergens: string[];
  budgetInr: number;
};

/** What the screen adds to each message it sends: when, and whether it was spoken (voice, T18b). */
export type ChatMeta = { at?: string; spoken?: boolean };

export type ChatMessage = UIMessage<ChatMeta>;

/** A message written while offline, sent when the connection is back. */
export type WaitingMessage = { text: string; spoken: boolean };

/** Sends a message to Genie as the user. `spoken`: it came from the microphone. */
export type SendText = (text: string, spoken?: boolean) => void;
