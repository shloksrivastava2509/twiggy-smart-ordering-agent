// Logging out also forgets the chat, in this tab and in every other one, so the next person
// on this browser does not see it. Each tab keeps its own chat, in its sessionStorage, under
// keys that start with this prefix, and only that tab can remove it: so the others are told.

export const CHAT_STORAGE_PREFIX = "twiggy-chat";

/** Log out goes to /login?logged_out=1, which shows "You’re logged out." (specs/profile.md 2). */
export const LOGGED_OUT_PARAM = "logged_out";

/** The browser carries messages on this channel to every other tab of this site. */
const CHANNEL = "twiggy-account";
const LOGGED_OUT = "logged-out";

/** Tells the other tabs that the user has logged out. */
export function tellOtherTabs(): void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(LOGGED_OUT);
  channel.close();
}

/** Calls `onLogout` when another tab logs out. Returns the function that stops listening. */
export function onLogoutElsewhere(onLogout: () => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event) => {
    if (event.data === LOGGED_OUT) onLogout();
  };
  return () => channel.close();
}

/** Forgets this tab's chat and opens the log-in page. */
export function leaveForLogin(): void {
  try {
    removeChatKeys(window.sessionStorage);
  } catch {
    // Storage is blocked in this browser, so no chat was kept there.
  }
  // A full page load on purpose: it wipes everything this tab held in memory, such as the
  // chat on screen or an MCP token.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- see the line above
  window.location.assign(`/login?${LOGGED_OUT_PARAM}=1`);
}

/** Removes every key that starts with CHAT_STORAGE_PREFIX. Other keys stay. */
export function removeChatKeys(storage: Pick<Storage, "length" | "key" | "removeItem">): void {
  // Collect first: removing while counting through the keys would skip some.
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key?.startsWith(CHAT_STORAGE_PREFIX)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}
