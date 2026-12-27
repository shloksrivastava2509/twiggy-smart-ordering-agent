// Restores this tab's chat on load, then saves it after every finished turn and every
// tray change.

import { useEffect, useRef } from "react";
import type { ChatMessage } from "./chat-types";
import { readSavedChat, writeSavedChat, type SavedChat } from "./saved-chat";

export function useSavedChat(
  userId: string,
  messages: ChatMessage[],
  trayChanges: readonly string[],
  restore: (saved: SavedChat) => void,
  busy: boolean,
) {
  /** What storage holds; null until the first run. */
  const saved = useRef<SavedChat | null>(null);

  useEffect(() => {
    // The first run restores, and saves nothing, so the saved chat is not overwritten.
    if (!saved.current) {
      saved.current = readSavedChat(sessionStorage, userId) ?? { messages, trayChanges };
      if (saved.current.messages.length > 0) restore(saved.current);
      return;
    }
    // While Genie is writing, his half reply is not saved, but a tray change is.
    const next = { messages: busy ? saved.current.messages : messages, trayChanges };
    if (next.messages === saved.current.messages && next.trayChanges === saved.current.trayChanges) return;
    saved.current = next;
    writeSavedChat(sessionStorage, userId, next);
  }, [userId, messages, trayChanges, busy, restore]);
}
