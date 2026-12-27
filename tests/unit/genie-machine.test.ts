// Genie's voice state machine (components/voice/genie-machine.ts). One describe per
// row group of the transition table in docs/design/genie-voice-plan.md section 2,
// then lead amendments G1 to G4, then races (late, repeated and stale events).
import { describe, expect, it } from "vitest";
import {
  genieReducer,
  initialGenieState,
  type GenieEffect,
  type GenieEvent,
  type GenieState,
  type GenieStep,
} from "@/components/voice/genie-machine";
import { previewPending, type PendingBill } from "@/components/voice/voice-text";

// ---- Fixtures: every state is in listen 1 unless a test says otherwise ----

const BILL: PendingBill = { confirmationId: "cnf_1", total: 269, justAsked: true };

const TEXT: GenieState = { mode: "text", notice: null, listenId: 1, busy: false };
const WAKING: GenieState = { mode: "waking", listenId: 1, busy: false };
const listening = (heard = ""): GenieState => ({ mode: "listening", heard, listenId: 1, busy: false });
const HOLDING: GenieState = { mode: "holdingYes", yesText: "haan", bill: BILL, listenId: 1, busy: false };
/** A voice turn whose request is running (status submitted was seen). */
const THINKING: GenieState = { mode: "thinking", spoken: true, listenId: 1, busy: true };
/** Thinking right after a voice send: the request has not been seen running yet. */
const THINKING_NOT_YET_BUSY: GenieState = { ...THINKING, busy: false };
const MINIMISED: GenieState = { mode: "minimised", notice: null, speaking: false, listenId: 1, busy: false };

const recStart = (listenId = 1): GenieEvent => ({ type: "recStart", listenId });
const interim = (text: string, listenId = 1): GenieEvent => ({ type: "interim", text, listenId });
const final = (text: string, bill: PendingBill | null = null, listenId = 1): GenieEvent => ({ type: "final", text, bill, listenId });
const recEnd = (bill: PendingBill | null = null, listenId = 1): GenieEvent => ({ type: "recEnd", bill, listenId });
const recError = (code: string, listenId = 1): GenieEvent => ({ type: "recError", code, listenId });
const silenceTimeout = (listenId = 1): GenieEvent => ({ type: "silenceTimeout", listenId });
const holdElapsed = (listenId = 1): GenieEvent => ({ type: "holdElapsed", listenId });
const status = (s: "submitted" | "streaming" | "ready" | "error", replyText?: string): GenieEvent => ({
  type: "chatStatus",
  status: s,
  replyText,
});
const MIC_TAP: GenieEvent = { type: "micTap" };
const GENIE_TAP: GenieEvent = { type: "genieTap" };
const BESIDE: GenieEvent = { type: "besideTap" };
const HIDDEN: GenieEvent = { type: "pageHidden" };

/** Runs events in order and collects every effect. */
function run(start: GenieState, events: GenieEvent[]): GenieStep {
  let state = start;
  const effects: GenieEffect[] = [];
  for (const event of events) {
    const step = genieReducer(state, event);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}

/** The texts sent to the chat. */
function sent(effects: GenieEffect[]): string[] {
  return effects.flatMap((e) => (e.type === "send" ? [e.text] : []));
}

function types(effects: GenieEffect[]): string[] {
  return effects.map((e) => e.type);
}

// ---- Transition table ----

describe("text", () => {
  it("starts in text with nothing running", () => {
    expect(initialGenieState).toEqual({ mode: "text", notice: null, listenId: 0, busy: false });
  });

  it("mic tap: waking, cancels speech, starts a new listen and focuses the genie", () => {
    expect(genieReducer(initialGenieState, MIC_TAP)).toEqual({
      state: { mode: "waking", listenId: 1, busy: false },
      effects: [{ type: "cancelSpeech" }, { type: "startRec", listenId: 1 }, { type: "focus", target: "genie" }],
    });
  });

  it("mic tap clears a notice", () => {
    expect(genieReducer({ ...TEXT, notice: "noMic" }, MIC_TAP).state.mode).toBe("waking");
  });
});

describe("waking", () => {
  it("recognition start: listening with an empty caption", () => {
    expect(genieReducer(WAKING, recStart())).toEqual({ state: listening(""), effects: [] });
  });

  it("a second start event (audiostart after start) changes nothing", () => {
    const state = listening("kuch");
    expect(genieReducer(state, recStart()).state).toBe(state);
  });

  it("a tap on the genie while waking changes nothing", () => {
    expect(genieReducer(WAKING, GENIE_TAP).state).toBe(WAKING);
  });
});

describe("waking or listening: errors", () => {
  it.each([
    ["not-allowed", WAKING],
    ["service-not-allowed", WAKING],
    ["not-allowed", listening("kuch")],
  ])("%s: text with the blocked notice, focus on the text box", (code, from) => {
    expect(genieReducer(from, recError(code))).toEqual({
      state: { ...TEXT, notice: "micBlocked" },
      effects: [{ type: "focus", target: "composer" }],
    });
  });

  it("tapping the mic again tries again and shows the same help if still blocked", () => {
    const { state } = run({ ...TEXT, notice: "micBlocked" }, [MIC_TAP, recError("not-allowed", 2)]);
    expect(state).toMatchObject({ mode: "text", notice: "micBlocked", listenId: 2 });
  });

  it.each([WAKING, listening()])("audio-capture: text with the no-microphone notice", (from) => {
    expect(genieReducer(from, recError("audio-capture")).state).toEqual({ ...TEXT, notice: "noMic" });
  });

  it.each(["network", "language-not-supported", "aborted", "bad-grammar"])("%s: minimised, voice isn't working", (code) => {
    expect(genieReducer(listening("kuch"), recError(code)).state).toEqual({ ...MINIMISED, notice: "voiceFailed" });
  });

  it("no-speech: minimised, I didn't catch that", () => {
    expect(genieReducer(listening(), recError("no-speech")).state).toEqual({ ...MINIMISED, notice: "notCaught" });
  });
});

describe("listening", () => {
  it("interim result: the caption updates", () => {
    expect(genieReducer(listening("kuch"), interim("kuch spicy veg"))).toEqual({ state: listening("kuch spicy veg"), effects: [] });
  });

  it("an interim result before the start event still listens", () => {
    expect(genieReducer(WAKING, interim("kuch")).state).toEqual(listening("kuch"));
  });

  it("genie tap: stops the mic and waits for the final words", () => {
    const state = listening("kuch spicy");
    expect(genieReducer(state, GENIE_TAP)).toEqual({ state, effects: [{ type: "stopRec" }] });
  });

  it("final words: thinking, and they are sent", () => {
    const text = "kuch spicy veg khana 300 ke andar peanut nahi";
    expect(genieReducer(listening(text), final(text))).toEqual({
      state: THINKING_NOT_YET_BUSY,
      effects: [{ type: "stopRec" }, { type: "send", text }],
    });
  });

  it("final words are trimmed before sending", () => {
    expect(sent(genieReducer(listening(), final("  pav bhaji  ")).effects)).toEqual(["pav bhaji"]);
  });

  it("a plain yes with a bill waiting goes to the yes hold, not to send", () => {
    expect(genieReducer(listening("haan"), final("haan", BILL))).toEqual({
      state: HOLDING,
      effects: [{ type: "stopRec" }],
    });
  });

  it("a plain yes with no bill waiting is sent (the server refuses to order without a preview)", () => {
    expect(sent(genieReducer(listening("haan"), final("haan", null)).effects)).toEqual(["haan"]);
  });

  it("a change request with a bill waiting is sent, not held", () => {
    const step = genieReducer(listening(), final("haan but make it two", BILL));
    expect(step.state.mode).toBe("thinking");
    expect(sent(step.effects)).toEqual(["haan but make it two"]);
  });

  it("genie tap then the final words: the same as final words", () => {
    const { state, effects } = run(listening("pav"), [GENIE_TAP, final("pav bhaji")]);
    expect(state.mode).toBe("thinking");
    expect(sent(effects)).toEqual(["pav bhaji"]);
  });

  it("end with words but no final result (Safari): the last words heard count", () => {
    const step = genieReducer(listening("pav bhaji"), recEnd());
    expect(step.state.mode).toBe("thinking");
    expect(sent(step.effects)).toEqual(["pav bhaji"]);
  });

  it("end with a heard yes and a bill waiting: the yes hold", () => {
    expect(genieReducer(listening("haan"), recEnd(BILL)).state).toEqual(HOLDING);
  });

  it.each<[string, GenieState, GenieEvent]>([
    ["no speech within 8 s", listening(), silenceTimeout()],
    ["end with no words", listening(), recEnd()],
    ["end with only spaces", listening("  "), recEnd()],
    ["empty final words", listening(), final("")],
    ["end while still waking", WAKING, recEnd()],
  ])("%s: minimised, I didn't catch that", (_, from, event) => {
    expect(genieReducer(from, event).state).toEqual({ ...MINIMISED, notice: "notCaught" });
  });

  it("the silence timeout stops the mic", () => {
    expect(genieReducer(listening(), silenceTimeout()).effects).toEqual([{ type: "stopRec" }]);
  });

  it("beside: aborts the mic, the words go into the text box unsent, focus on the text box", () => {
    expect(genieReducer(listening("kuch spicy"), BESIDE)).toEqual({
      state: TEXT,
      effects: [{ type: "abortRec" }, { type: "fillComposer", text: "kuch spicy" }, { type: "focus", target: "composer" }],
    });
  });

  it("beside with no words heard leaves the text box alone", () => {
    expect(types(genieReducer(listening(), BESIDE).effects)).toEqual(["abortRec", "focus"]);
  });

  it("the language toggle and other taps send nothing to the machine; unknown events change nothing", () => {
    const state = listening("kuch");
    for (const event of [MIC_TAP, { type: "holdCancel" }, { type: "sendNow" }, { type: "speechEnd" }] as GenieEvent[]) {
      expect(genieReducer(state, event).state).toBe(state);
    }
  });
});

describe("holdingYes", () => {
  it("3 s pass: thinking, and the yes is sent", () => {
    expect(genieReducer(HOLDING, holdElapsed())).toEqual({
      state: THINKING_NOT_YET_BUSY,
      effects: [{ type: "send", text: "haan" }],
    });
  });

  it("Send now: thinking, and the yes is sent", () => {
    expect(sent(genieReducer(HOLDING, { type: "sendNow" }).effects)).toEqual(["haan"]);
  });

  it("Cancel: minimised with 'Not sent', nothing sent", () => {
    expect(genieReducer(HOLDING, { type: "holdCancel" })).toEqual({
      state: { ...MINIMISED, notice: "notSent" },
      effects: [],
    });
  });

  it("beside: text with the yes in the text box, unsent", () => {
    expect(genieReducer(HOLDING, BESIDE)).toEqual({
      state: TEXT,
      effects: [{ type: "fillComposer", text: "haan" }, { type: "focus", target: "composer" }],
    });
  });

  it("a tap on the genie or the mic does not send", () => {
    expect(genieReducer(HOLDING, GENIE_TAP).state).toBe(HOLDING);
    expect(genieReducer(HOLDING, MIC_TAP).state).toBe(HOLDING);
  });
});

describe("thinking", () => {
  it("status submitted then streaming: still thinking, request seen running", () => {
    const { state, effects } = run(THINKING_NOT_YET_BUSY, [status("submitted"), status("streaming")]);
    expect(state).toEqual(THINKING);
    expect(effects).toEqual([]);
  });

  it("stream finishes on a spoken turn: minimised, scroll to the reply, read it aloud", () => {
    expect(genieReducer(THINKING, status("ready", "Here are three picks."))).toEqual({
      state: { ...MINIMISED, speaking: true },
      effects: [{ type: "scrollToReply" }, { type: "speak", text: "Here are three picks." }],
    });
  });

  it("stream finishes with nothing to read: minimised, not speaking", () => {
    expect(genieReducer(THINKING, status("ready", "  "))).toEqual({ state: MINIMISED, effects: [{ type: "scrollToReply" }] });
    expect(genieReducer(THINKING, status("ready")).state).toEqual(MINIMISED);
  });

  it("stream finishes on a turn that was not spoken: no speech", () => {
    const step = genieReducer({ ...THINKING, spoken: false }, status("ready", "Done."));
    expect(step).toEqual({ state: MINIMISED, effects: [{ type: "scrollToReply" }] });
  });

  it("stream fails (503, 429 or network): minimised with the reply-failed notice", () => {
    expect(genieReducer(THINKING, status("error"))).toEqual({ state: { ...MINIMISED, notice: "replyFailed" }, effects: [] });
  });

  it("Try again resends: status submitted from minimised goes back to thinking", () => {
    const failed: GenieState = { ...MINIMISED, notice: "replyFailed" };
    expect(genieReducer(failed, status("submitted")).state).toEqual({ ...THINKING, spoken: false });
  });

  it("beside: text, the request keeps running (no abort effect), Send waits for the reply", () => {
    const step = genieReducer(THINKING, BESIDE);
    expect(step).toEqual({ state: { ...TEXT, busy: true }, effects: [{ type: "focus", target: "composer" }] });
    expect(types(step.effects)).not.toContain("abortRec");
    // The reply then arrives in text mode: no speech, and the mic may open again.
    const after = run(step.state, [status("ready", "Done."), MIC_TAP]);
    expect(types(after.effects)).not.toContain("speak");
    expect(after.state.mode).toBe("waking");
  });

  it("a tap on the genie: no change and no effect", () => {
    expect(genieReducer(THINKING, GENIE_TAP)).toEqual({ state: THINKING, effects: [] });
    expect(genieReducer(THINKING, GENIE_TAP).state).toBe(THINKING);
  });
});

describe("minimised", () => {
  it("a tap on the genie: cancels speech, then a new listen", () => {
    expect(genieReducer({ ...MINIMISED, speaking: true }, GENIE_TAP)).toEqual({
      state: { mode: "waking", listenId: 2, busy: false },
      effects: [{ type: "cancelSpeech" }, { type: "startRec", listenId: 2 }],
    });
  });

  it("a tap on the genie clears a notice", () => {
    expect(genieReducer({ ...MINIMISED, notice: "notCaught" }, GENIE_TAP).state.mode).toBe("waking");
  });

  it("beside: cancels speech, text, focus on the text box", () => {
    expect(genieReducer({ ...MINIMISED, speaking: true }, BESIDE)).toEqual({
      state: TEXT,
      effects: [{ type: "cancelSpeech" }, { type: "focus", target: "composer" }],
    });
  });

  it("a printable key: cancels speech, text, the key goes into the text box", () => {
    expect(genieReducer(MINIMISED, { type: "printableKey", key: "p" })).toEqual({
      state: TEXT,
      effects: [{ type: "cancelSpeech" }, { type: "fillComposer", text: "p" }, { type: "focus", target: "composer" }],
    });
  });

  it("a control that sends a chat message (the bill's Yes): thinking, speech stops, not read aloud", () => {
    expect(genieReducer({ ...MINIMISED, speaking: true }, status("submitted"))).toEqual({
      state: { ...THINKING, spoken: false },
      effects: [{ type: "cancelSpeech" }],
    });
  });

  it("speech ends: still minimised, not speaking", () => {
    expect(genieReducer({ ...MINIMISED, speaking: true }, { type: "speechEnd" }).state).toEqual(MINIMISED);
  });

  it("taps that are not the genie or beside (controls) reach the machine as nothing, so it stays minimised", () => {
    for (const event of [MIC_TAP, { type: "sendNow" }, { type: "holdCancel" }] as GenieEvent[]) {
      expect(genieReducer(MINIMISED, event).state).toBe(MINIMISED);
    }
  });
});

describe("page hidden", () => {
  it("waking: aborts the mic and goes to text", () => {
    expect(genieReducer(WAKING, HIDDEN)).toEqual({ state: TEXT, effects: [{ type: "abortRec" }] });
  });

  it("listening: aborts the mic, text, the words kept in the text box", () => {
    expect(genieReducer(listening("kuch spicy"), HIDDEN)).toEqual({
      state: TEXT,
      effects: [{ type: "abortRec" }, { type: "fillComposer", text: "kuch spicy" }],
    });
  });

  it("holding a yes: nothing is sent, text with the yes in the box, and the hold timer is then ignored", () => {
    const { state, effects } = run(HOLDING, [HIDDEN, holdElapsed()]);
    expect(state).toEqual(TEXT);
    expect(effects).toEqual([{ type: "fillComposer", text: "haan" }]);
  });

  it("thinking: keeps thinking (no abort), then shows the reply without reading it aloud", () => {
    const hidden = genieReducer(THINKING, HIDDEN);
    expect(hidden).toEqual({ state: { ...THINKING, spoken: false }, effects: [] });
    expect(run(hidden.state, [status("ready", "Here are three picks.")])).toEqual({
      state: MINIMISED,
      effects: [{ type: "scrollToReply" }],
    });
  });

  it("thinking: a failure while hidden still ends thinking", () => {
    expect(run(THINKING, [HIDDEN, status("error")]).state).toEqual({ ...MINIMISED, notice: "replyFailed" });
  });

  it("minimised: cancels speech and stays minimised", () => {
    expect(genieReducer({ ...MINIMISED, speaking: true, notice: "notCaught" }, HIDDEN)).toEqual({
      state: { ...MINIMISED, notice: "notCaught" },
      effects: [{ type: "cancelSpeech" }],
    });
  });

  it("text: nothing to do", () => {
    expect(genieReducer(TEXT, HIDDEN).state).toBe(TEXT);
  });
});

// ---- Lead amendments ----

describe("G1: a tap on empty space returns to text in every voice state", () => {
  it.each<[string, GenieState]>([
    ["waking", WAKING],
    ["listening", listening("kuch")],
    ["holdingYes", HOLDING],
    ["thinking", THINKING],
    ["minimised", MINIMISED],
  ])("%s", (_, from) => {
    const step = genieReducer(from, BESIDE);
    expect(step.state.mode).toBe("text");
    expect(step.effects.at(-1)).toEqual({ type: "focus", target: "composer" });
  });

  it("in text it does nothing", () => {
    expect(genieReducer(TEXT, BESIDE).state).toBe(TEXT);
  });
});

describe("G3: a yes with an amount is held too", () => {
  it("'yes, 2150' with a bill above the limit goes to the hold, then sends", () => {
    const big: PendingBill = { confirmationId: "cnf_big", total: 2150, justAsked: true };
    const held = genieReducer(listening("yes 2150"), final("yes, 2150", big));
    expect(held.state).toMatchObject({ mode: "holdingYes", yesText: "yes, 2150", bill: big });
    expect(sent(held.effects)).toEqual([]);
    expect(sent(genieReducer(held.state, holdElapsed()).effects)).toEqual(["yes, 2150"]);
  });
});

describe("G4: during the hold, a tap on empty space cancels the send", () => {
  it("nothing is sent, even when the 3 s timer fires afterwards", () => {
    const { state, effects } = run(HOLDING, [BESIDE, holdElapsed()]);
    expect(state.mode).toBe("text");
    expect(sent(effects)).toEqual([]);
  });
});

// ---- Races: late, repeated and stale events never send twice or after a cancel ----

describe("races", () => {
  it("the hold timer firing after Cancel sends nothing", () => {
    expect(sent(run(HOLDING, [{ type: "holdCancel" }, holdElapsed()]).effects)).toEqual([]);
  });

  it("Send now then the timer, or Send now twice, sends once", () => {
    expect(sent(run(HOLDING, [{ type: "sendNow" }, holdElapsed()]).effects)).toEqual(["haan"]);
    expect(sent(run(HOLDING, [{ type: "sendNow" }, { type: "sendNow" }]).effects)).toEqual(["haan"]);
    expect(sent(run(HOLDING, [holdElapsed(), holdElapsed()]).effects)).toEqual(["haan"]);
  });

  it("a second final result, or an end after the final, does not send again", () => {
    const { effects } = run(listening("pav bhaji"), [final("pav bhaji"), final("pav bhaji"), recEnd()]);
    expect(sent(effects)).toEqual(["pav bhaji"]);
  });

  it("an end after a held yes does not skip the hold", () => {
    const { state, effects } = run(listening("haan"), [final("haan", BILL), recEnd(BILL), final("haan", BILL)]);
    expect(state).toEqual(HOLDING);
    expect(sent(effects)).toEqual([]);
  });

  it("final words that arrive after beside are not sent", () => {
    expect(sent(run(listening("kuch"), [BESIDE, final("kuch spicy")]).effects)).toEqual([]);
  });

  it("a hold timer left over from an earlier listen does not cut a new hold short", () => {
    // Listen 1 heard "haan", was cancelled; listen 2 heard "haan" again; listen 1's timer fires late.
    const { state, effects } = run(HOLDING, [
      { type: "holdCancel" },
      GENIE_TAP,
      recStart(2),
      final("haan", BILL, 2),
      holdElapsed(1),
    ]);
    expect(state).toMatchObject({ mode: "holdingYes", listenId: 2 });
    expect(sent(effects)).toEqual([]);
    expect(sent(genieReducer(state, holdElapsed(2)).effects)).toEqual(["haan"]);
  });

  it("an abort error and end from an earlier listen do not stop a new one", () => {
    const { state } = run(listening("kuch"), [BESIDE, MIC_TAP, recError("aborted", 1), recEnd(null, 1), recStart(2)]);
    expect(state).toEqual({ ...listening(""), listenId: 2 });
  });

  it("a silence timeout that fires just after words arrived does not drop them", () => {
    const state = listening("pav");
    expect(genieReducer(state, silenceTimeout()).state).toBe(state);
  });

  it("an old 'ready' before the request is seen running does not end thinking", () => {
    const { state, effects } = run(THINKING_NOT_YET_BUSY, [status("ready", "old reply")]);
    expect(state).toBe(THINKING_NOT_YET_BUSY);
    expect(effects).toEqual([]);
    expect(run(THINKING_NOT_YET_BUSY, [status("error")]).state).toBe(THINKING_NOT_YET_BUSY);
  });

  it("a repeated 'ready' reads the reply aloud once", () => {
    const { effects } = run(THINKING, [status("ready", "Done."), status("ready", "Done.")]);
    expect(types(effects).filter((t) => t === "speak")).toHaveLength(1);
  });

  it("the bill's Yes button tapped during the hold: the hold never sends a second yes", () => {
    const { state, effects } = run(HOLDING, [status("submitted"), holdElapsed(), { type: "sendNow" }]);
    expect(state).toEqual({ ...THINKING, spoken: false });
    expect(sent(effects)).toEqual([]);
  });

  it("a control that sends while listening: the mic is aborted and the late final is not sent", () => {
    const { state, effects } = run(listening("kuch"), [status("submitted"), final("kuch spicy")]);
    expect(state).toEqual({ ...THINKING, spoken: false });
    expect(types(effects)).toEqual(["abortRec"]);
  });

  it("the mic does not open while a reply is still coming (a typed turn is streaming)", () => {
    const busyText: GenieState = { ...TEXT, busy: true };
    expect(genieReducer(busyText, MIC_TAP)).toEqual({ state: busyText, effects: [] });
    expect(genieReducer(TEXT, status("submitted")).state).toEqual(busyText);
    expect(genieReducer(busyText, status("ready")).state).toEqual(TEXT);
  });
});

// ---- Whole flows, as the hook would drive them ----

describe("flows", () => {
  it("S1: speak, think, shrink with the reply read aloud, talk again", () => {
    const words = "kuch spicy veg khana 300 ke andar peanut nahi";
    const { state, effects } = run(initialGenieState, [
      MIC_TAP,
      recStart(1),
      interim("kuch spicy", 1),
      interim(words, 1),
      final(words, null, 1),
      status("submitted"),
      status("streaming"),
      status("ready", "Here are three picks."),
      GENIE_TAP,
    ]);
    expect(sent(effects)).toEqual([words]);
    expect(types(effects)).toEqual([
      "cancelSpeech", "startRec", "focus", // mic tap
      "stopRec", "send", // final words
      "scrollToReply", "speak", // reply done
      "cancelSpeech", "startRec", // talk again
    ]);
    expect(state).toEqual({ mode: "waking", listenId: 2, busy: false });
  });

  it("T18: a spoken 'haan' after a preview goes through the hold; before any preview it is sent as a plain message", () => {
    const previewMessage = {
      id: "a1",
      role: "assistant" as const,
      parts: [
        {
          type: "tool-preview_order" as const,
          toolCallId: "c1",
          state: "output-available" as const,
          input: {},
          output: { confirmation_id: "cnf_1", breakdown: { total: 269 } },
        },
      ],
    };
    const afterPreview = run(initialGenieState, [MIC_TAP, recStart(1), final("haan", previewPending([previewMessage]), 1)]);
    expect(afterPreview.state).toMatchObject({ mode: "holdingYes", bill: { total: 269 } });
    expect(sent(afterPreview.effects)).toEqual([]);
    expect(sent(genieReducer(afterPreview.state, holdElapsed(1)).effects)).toEqual(["haan"]);

    const noPreview = run(initialGenieState, [MIC_TAP, recStart(1), final("haan", previewPending([]), 1)]);
    expect(noPreview.state.mode).toBe("thinking");
  });
});
