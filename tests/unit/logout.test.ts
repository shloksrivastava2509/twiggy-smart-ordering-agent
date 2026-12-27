// Logging out in one tab tells the others (components/account/logout.ts). Node has the
// browser's BroadcastChannel, so the real one is used.
import { expect, it, vi } from "vitest";
import { onLogoutElsewhere, tellOtherTabs } from "@/components/account/logout";

it("every other tab hears a logout, until it stops listening", async () => {
  const chatTab = vi.fn();
  const profileTab = vi.fn();
  const stopChat = onLogoutElsewhere(chatTab);
  const stopProfile = onLogoutElsewhere(profileTab);

  tellOtherTabs();
  await vi.waitFor(() => expect(profileTab).toHaveBeenCalledTimes(1));
  expect(chatTab).toHaveBeenCalledTimes(1);

  stopChat();
  tellOtherTabs();
  await vi.waitFor(() => expect(profileTab).toHaveBeenCalledTimes(2));
  expect(chatTab).toHaveBeenCalledTimes(1);
  stopProfile();
});
