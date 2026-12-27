// The chat's one status region (components/chat/announcer.tsx).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Announcer } from "@/components/chat/announcer";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Every line the region shows, in order. */
function linesOf(announcer: Announcer): string[] {
  const lines: string[] = [];
  announcer.subscribe(() => announcer.snapshot() !== "" && lines.push(announcer.snapshot()));
  return lines;
}

it("says only the last of two lines said together: the chat's, then the voice's", () => {
  const announcer = new Announcer();
  const lines = linesOf(announcer);
  announcer.say("Genie replied.");
  announcer.say("Genie replied. Tap Genie to talk.");
  vi.runAllTimers();
  expect(lines).toEqual(["Genie replied. Tap Genie to talk."]);
});

it("says the same line twice if it happens twice", () => {
  const announcer = new Announcer();
  const lines = linesOf(announcer);
  announcer.say("Genie replied.");
  vi.runAllTimers();
  announcer.say("Genie replied.");
  vi.runAllTimers();
  expect(lines).toEqual(["Genie replied.", "Genie replied."]);
});
