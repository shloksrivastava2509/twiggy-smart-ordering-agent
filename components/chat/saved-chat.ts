// The chat is kept for this browser tab only (sessionStorage), so a reload does not
// lose it. The server does not save it. Logging out removes it
// (components/account/logout.ts removes every key starting with "twiggy-chat"), and a
// chat saved by another user is ignored.

import type { UIMessage } from "ai";

export const CHAT_STORAGE_KEY = "twiggy-chat";

/**
 * The chat, and what came before each tray change made on the screen (read/bill.ts,
 * noteTrayChange): kept with it, so a cancelled bill stays out of date after a reload.
 */
export type SavedChat = { messages: readonly UIMessage[]; trayChanges: readonly string[] };

type Saved = SavedChat & { userId: string };

/** What this user saved in this tab, or null. Anything unreadable counts as nothing. */
export function readSavedChat(storage: Pick<Storage, "getItem">, userId: string): SavedChat | null {
  try {
    const saved = JSON.parse(storage.getItem(CHAT_STORAGE_KEY) ?? "null") as Partial<Saved> | null;
    if (saved?.userId !== userId || !Array.isArray(saved.messages)) return null;
    // Chats saved before trayChanges existed have none.
    const changes = Array.isArray(saved.trayChanges) ? saved.trayChanges.filter((id) => typeof id === "string") : [];
    return { messages: saved.messages, trayChanges: changes };
  } catch {
    return null;
  }
}

/** Saves the chat. If the browser refuses (storage full or blocked), the chat just is not kept. */
export function writeSavedChat(storage: Pick<Storage, "setItem">, userId: string, { messages, trayChanges }: SavedChat): void {
  try {
    const saved: Saved = { userId, messages, trayChanges };
    storage.setItem(CHAT_STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Nothing to do: keeping the chat is a convenience.
  }
}
