// Every word voice mode shows or says (components/voice/voice-copy.ts), against
// docs/design/specs/genie-voice.md sections 4, 5 and 7.
import { describe, expect, it } from "vitest";
import type { GenieState, Notice } from "@/components/voice/genie-machine";
import {
  AI_BUSY,
  announcement,
  bandText,
  captionLang,
  captionWords,
  fillComposer,
  genieLabel,
  holdLine,
  noticeText,
  OFFLINE,
  stageWords,
} from "@/components/voice/voice-copy";

const base = { listenId: 1, busy: false };
const text: GenieState = { ...base, mode: "text", notice: null };
const waking: GenieState = { ...base, mode: "waking" };
const listening: GenieState = { ...base, mode: "listening", heard: "" };
const thinking: GenieState = { ...base, mode: "thinking", spoken: true };
const small: GenieState = { ...base, mode: "minimised", notice: null, speaking: false };
const holding: GenieState = { ...base, mode: "holdingYes", yesText: "haan", bill: { confirmationId: "cnf_1", total: 269, justAsked: true } };
const context = { lang: "en-IN" as const, canRetry: true, stillThinking: false };

describe("notices", () => {
  it.each<[Notice, string]>([
    ["micBlocked", "Microphone is blocked. Allow it in your browser’s site settings, or type here."],
    ["noMic", "No microphone found. You can type instead."],
    ["notCaught", "I didn’t catch that. Tap me to try again."],
    ["voiceFailed", "Voice isn’t working right now. Tap me to try again, or tap here to type."],
    ["notSent", "Not sent. Nothing was ordered."],
    ["replyFailed", AI_BUSY],
  ])("%s", (notice, words) => {
    expect(noticeText(notice, null)).toBe(words);
  });

  it("a failed reply is announced in the route's words when there are some", () => {
    expect(noticeText("replyFailed", "Please wait a minute.")).toBe("Please wait a minute.");
    expect(noticeText("notCaught", "Please wait a minute.")).toBe("I didn’t catch that. Tap me to try again.");
  });

  it("beside the genie a failed reply is one short line, because the chat has the reason", () => {
    expect(stageWords({ ...small, notice: "replyFailed" }, context).notice).toBe("I couldn’t answer that.");
    expect(stageWords({ ...small, notice: "offline" }, context).notice).toBe(OFFLINE);
  });

  it("only a failed reply that is safe to resend offers Try again", () => {
    const failed: GenieState = { ...small, notice: "replyFailed" };
    expect(stageWords(failed, context).retry).toBe(true);
    expect(stageWords(failed, { ...context, canRetry: false }).retry).toBe(false);
    expect(stageWords({ ...small, notice: "notCaught" }, context).retry).toBe(false);
  });
});

describe("the stage's words", () => {
  it("every voice state has words", () => {
    for (const state of [waking, listening, holding, thinking, small, { ...small, notice: "notCaught" as const }]) {
      const words = stageWords(state, context);
      expect(words.status ?? words.notice).toBeTruthy();
      expect(genieLabel(state)).toBeTruthy();
      expect(bandText(state)).toBeTruthy();
    }
  });

  it("names the language it listens in", () => {
    expect(stageWords(listening, context)).toMatchObject({ status: "Listening · English", hint: "Tap Genie when you’re done", blip: true });
    expect(stageWords(listening, { ...context, lang: "hi-IN" }).status).toBe("Listening · Hindi");
  });

  it("says it is still thinking after a tap", () => {
    expect(stageWords(thinking, context).status).toBe("Genie is thinking");
    expect(stageWords(thinking, { ...context, stillThinking: true }).status).toBe("Still thinking");
  });
});

describe("the hold line", () => {
  it("says that the order is being placed, with or without the amount in the yes", () => {
    expect(holdLine("haan", 269)).toEqual({ heard: "Heard: ‘haan’.", lead: "Placing your ₹269 order in" });
    expect(holdLine("yes, 2424", 2424)).toEqual({ heard: "Heard: ‘yes, 2424’.", lead: "Placing your ₹2,424 order in" });
  });

  it("says only that the yes is being sent when it cannot place the bill on screen", () => {
    expect(holdLine("haan", 269, false).lead).toBe("Sending your yes for ₹269 in");
    expect(holdLine("yes, 2424", 2424, false).lead).toBe("Sending your yes for ₹2,424 in");
  });
});

describe("the caption", () => {
  it("greys the last two words, which may still change", () => {
    expect(captionWords("kuch spicy  veg khana").filter(({ soft }) => soft).map(({ word }) => word)).toEqual(["veg", "khana"]);
    expect(captionWords("kuch")).toEqual([{ word: "kuch", soft: true }]);
    expect(captionWords(" ")).toEqual([]);
  });

  it("knows Hindi from Hinglish", () => {
    expect(captionLang("कुछ अच्छा")).toBe("hi");
    expect(captionLang("kuch accha")).toBe("hi-Latn");
  });
});

describe("fillComposer", () => {
  it("adds the words after what was typed", () => {
    expect(fillComposer("", "kuch spicy", "words")).toBe("kuch spicy");
    expect(fillComposer("veg only ", "kuch spicy", "words")).toBe("veg only kuch spicy");
  });

  it("adds a typed key as it is", () => {
    expect(fillComposer("veg", "k", "key")).toBe("vegk");
  });
});

describe("announcements", () => {
  const spoken = { lang: "en-IN" as const, errorText: null, sent: null, filled: false, leftWhileThinking: false };

  it.each<[string, GenieState, GenieState, Partial<typeof spoken> | { sent: string }, string | null]>([
    ["mic pressed", text, waking, {}, "Getting the mic ready."],
    ["mic on", waking, listening, {}, "Listening, English. Tap Genie when you’re done."],
    ["words arriving", listening, { ...listening, heard: "kuch" }, {}, null],
    ["words sent", listening, thinking, { sent: "kuch spicy" }, "Heard: kuch spicy. Genie is thinking."],
    ["a yes held", listening, holding, {}, "Heard: ‘haan’. Placing your ₹269 order in 3 seconds. Cancel or Send now."],
    ["reply, silent", thinking, small, {}, "Genie replied. Tap Genie to talk."],
    ["reply, read aloud", thinking, { ...small, speaking: true }, {}, "Genie replied."],
    ["nothing heard", listening, { ...small, notice: "notCaught" }, {}, "I didn’t catch that. Tap me to try again."],
    ["back, no words", listening, text, {}, "Back to typing."],
    ["back, with words", listening, text, { filled: true }, "Back to typing. Your words are in the box, not sent."],
    ["mic blocked", waking, { ...text, notice: "micBlocked" }, {}, "Microphone is blocked. Allow it in your browser’s site settings, or type here."],
    ["a typed turn answered", { ...text, busy: true }, text, {}, null],
  ])("%s", (_, before, after, change, words) => {
    expect(announcement(before, after, { ...spoken, ...change })).toBe(words);
  });
});
