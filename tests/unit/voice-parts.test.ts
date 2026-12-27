// The small pure parts of voice mode: poses, the morph's start, the keyboard's height,
// the reading voice, and what the browser bundle may import.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GenieState } from "@/components/voice/genie-machine";
import { keyboardInset } from "@/components/voice/keyboard-inset";
import { morphStart, poseFor, POSES, type RiseStep } from "@/components/voice/poses";
import { pickVoice, unlockSpeech } from "@/components/voice/speech";
import { stubSpeechOutput } from "./voice-fakes";

const root = join(__dirname, "..", "..");
const base = { listenId: 1, busy: false };
const waking: GenieState = { ...base, mode: "waking" };
const listening: GenieState = { ...base, mode: "listening", heard: "" };
const holding: GenieState = { ...base, mode: "holdingYes", yesText: "haan", bill: { confirmationId: "c", total: 269, justAsked: true } };
const small: GenieState = { ...base, mode: "minimised", notice: null, speaking: false };
const context = { step: 3 as RiseStep, fromSmall: false, closing: false, phone: false, reducedMotion: false };

describe("poseFor", () => {
  it("rises from the mic step by step, and listens only once the mic is on", () => {
    const steps: RiseStep[] = [0, 1, 2, 3];
    expect(steps.map((step) => poseFor(waking, { ...context, step }))).toEqual(["closed", "rise", "rise2", "rise2"]);
    expect(steps.map((step) => poseFor(listening, { ...context, step }))).toEqual(["closed", "rise", "rise2", "listening"]);
  });

  it("has no lid to lift when the small genie was tapped", () => {
    expect(poseFor(waking, { ...context, step: 0, fromSmall: true })).toBe("rise2");
  });

  it("goes straight to listening with reduced motion", () => {
    expect(poseFor(waking, { ...context, step: 0, reducedMotion: true })).toBe("listening");
  });

  it("stays small on phones during the yes hold, so the bill is in view", () => {
    expect(poseFor(holding, context)).toBe("hold");
    expect(poseFor(holding, { ...context, phone: true })).toBe("small");
  });

  it("small, speaking, sorry, and closed on the way out", () => {
    expect(poseFor(small, context)).toBe("small");
    expect(poseFor({ ...small, speaking: true }, context)).toBe("speaking");
    expect(poseFor({ ...small, notice: "notCaught" }, context)).toBe("sorry");
    expect(poseFor(small, { ...context, closing: true })).toBe("closed");
  });

  it("every pose has styles", () => {
    const css = readFileSync(join(root, "components/voice/GenieCharacter.module.css"), "utf8");
    for (const pose of POSES) expect(css).toContain(`[data-pose="${pose}"]`);
  });
});

describe("morphStart", () => {
  const figure = { left: 200, top: 600, width: 200, height: 200 };

  it("puts the handi on the mic: same centre line, as wide as the mic", () => {
    const mic = { left: 270, top: 700, width: 60, height: 60 };
    // Scale 60/84; the rim (44 above the bottom) lands on the mic's centre, y = 730.
    const scale = 60 / 84;
    expect(morphStart(mic, figure)).toBe(`translate(0px, ${730 - 800 + 44 * scale}px) scale(${scale})`);
  });

  it("never starts larger than the genie itself", () => {
    expect(morphStart({ left: 0, top: 0, width: 500, height: 500 }, figure)).toContain("scale(1)");
  });
});

describe("keyboardInset", () => {
  const iPhone = { layoutHeight: 740, visibleHeight: 404, visibleTop: 0, scale: 1, typing: true };

  it("is the height hidden under the keyboard while typing", () => {
    expect(keyboardInset(iPhone)).toBe(336);
    expect(keyboardInset({ ...iPhone, visibleTop: 200 })).toBe(136); // Safari has moved the page up
  });

  it("is 0 when nothing is hidden, when nobody types, and when zoomed in", () => {
    expect(keyboardInset({ ...iPhone, visibleHeight: 740 })).toBe(0);
    expect(keyboardInset({ ...iPhone, typing: false })).toBe(0);
    expect(keyboardInset({ ...iPhone, scale: 2 })).toBe(0);
  });

  it("ignores the bounce at the top of the page", () => {
    expect(keyboardInset({ ...iPhone, visibleHeight: 740, visibleTop: -60 })).toBe(0);
  });
});

describe("speech output", () => {
  afterEach(() => vi.unstubAllGlobals());

  const ENGLISH = "I found two dishes under 300 rupees.";
  const HINGLISH = "Yeh do dishes 300 ke andar hain.";
  const voice = (name: string, lang: string, voiceURI = name) => ({ name, lang, voiceURI });
  const lekha = voice("Lekha", "hi_IN");
  const rishi = voice("Rishi", "en-IN");
  const samantha = voice("Samantha", "en-US");

  it("reads English with an English voice, and Hindi or Hinglish with a Hindi one", () => {
    expect(pickVoice([lekha, samantha, rishi], ENGLISH)).toBe(rishi);
    expect(pickVoice([rishi, lekha], HINGLISH)).toBe(lekha);
    expect(pickVoice([rishi, lekha], "यह दो डिश हैं।")).toBe(lekha);
    expect(pickVoice([samantha, rishi], HINGLISH)).toBe(rishi);
  });

  it("leaves the choice to the browser if no voice fits", () => {
    expect(pickVoice([samantha], HINGLISH)).toBeNull();
    expect(pickVoice([lekha], ENGLISH)).toBeNull();
    expect(pickVoice([], ENGLISH)).toBeNull();
  });

  it("prefers a natural voice to a nearer accent, and avoids the robotic ones", () => {
    const enhanced = voice("Samantha", "en-US", "com.apple.voice.enhanced.en-US.Samantha");
    expect(pickVoice([rishi, enhanced], ENGLISH)).toBe(enhanced);
    expect(pickVoice([voice("Grandma (English (UK))", "en-GB"), samantha], ENGLISH)).toBe(samantha);
  });

  it("knows whether a tap allowed it, because an iPhone refuses without a word", () => {
    const output = stubSpeechOutput({ allowed: false });
    expect(unlockSpeech()).toBe(false);
    output.allowed = true;
    expect(unlockSpeech()).toBe(true);
    expect(output.spoken).toMatchObject([{ text: "", volume: 0 }]);
  });
});

describe("what voice files import from the server's code", () => {
  const ALLOWED = ["@/lib/genie/affirm", "@/lib/genie/language"];

  it.each(ALLOWED)("%s imports nothing itself", (from) => {
    expect(readFileSync(join(root, `${from.slice(2)}.ts`), "utf8")).not.toMatch(/^import\s/m);
  });

  it.each(readdirSync(join(root, "components/voice")).filter((file) => /\.tsx?$/.test(file)))("%s", (file) => {
    const source = readFileSync(join(root, "components/voice", file), "utf8");
    const values = [...source.matchAll(/^import\s+(?!type\s)[^;]*?from\s+"(@\/lib\/[^"]+)";/gm)].map(([, from]) => from);
    expect(values.filter((from) => !ALLOWED.includes(from))).toEqual([]);
  });
});
