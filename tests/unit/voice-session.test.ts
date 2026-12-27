// Voice mode without React (components/voice/voice-session.ts): what a press does at
// once, what is sent and when, and that speech output and the microphone never overlap.
import type { UIMessage } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LISTEN_MS } from "@/components/voice/listener";
import { CLOSE_MS } from "@/components/voice/poses";
import { unlockSpeech } from "@/components/voice/speech";
import { MIC_BUSY, OFFLINE } from "@/components/voice/voice-copy";
import { HOLD_MS, VoiceSession, type VoiceOptions } from "@/components/voice/voice-session";
import { HandRecognizer, results, stubSpeechOutput } from "./voice-fakes";

const bill = {
  id: "a1",
  role: "assistant",
  parts: [
    { type: "tool-preview_order", toolCallId: "c1", state: "output-available", input: {}, output: { confirmation_id: "cnf_1", breakdown: { total: 269 } } },
    { type: "text", text: "The total is ₹269." },
  ],
} as unknown as UIMessage;
const reply = { id: "a2", role: "assistant", parts: [{ type: "text", text: "Here are 3 picks under ₹300" }] } as UIMessage;

let mic: HandRecognizer;
let output: ReturnType<typeof stubSpeechOutput>;
let options: VoiceOptions;
let session: VoiceSession;
let composer: string;
let said: string[];

/** Change what the screen passes in, as a render does. */
function render(change: Partial<VoiceOptions>) {
  options = { ...options, ...change };
  session.update(options, false);
  if (change.status) session.chatStatusChanged();
  if (change.waiting !== undefined) session.waitingChanged();
}
const mode = () => session.snapshot().state.mode;
const sent = () => vi.mocked(options.sendMessage).mock.calls.map(([message]) => message.text);

function hear(words: string) {
  mic.onstart?.();
  mic.onresult?.(results([words, true]));
  mic.onend?.();
}

function answer(messages: UIMessage[] = [reply]) {
  render({ status: "submitted" });
  render({ status: "streaming" });
  render({ status: "ready", messages });
}

beforeEach(() => {
  vi.useFakeTimers();
  output = stubSpeechOutput({ allowed: true });
  mic = new HandRecognizer();
  composer = "";
  said = [];
  options = {
    status: "ready",
    messages: [],
    sendMessage: vi.fn(),
    regenerate: vi.fn(),
    setComposerText: (update) => {
      composer = update(composer);
    },
    focusComposer: vi.fn(),
    lang: "hi-IN",
    announce: (text) => said.push(text),
    createRecognizer: () => mic,
  };
  session = new VoiceSession(options);
});
afterEach(() => {
  session.leave();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the mic press", () => {
  it("starts the microphone before the press returns, in the chosen language", () => {
    session.pressMic();
    expect(mic.start).toHaveBeenCalledTimes(1);
    expect(mic.lang).toBe("hi-IN");
    expect(mode()).toBe("waking");
    expect(session.snapshot().focus).toEqual({ target: "genie" });
  });

  it("does nothing but say why while a reply is coming", () => {
    render({ status: "streaming" });
    session.pressMic();
    expect(mic.start).not.toHaveBeenCalled();
    expect(said).toEqual([MIC_BUSY]);
  });

  it("announces the failure last when the browser cannot start", () => {
    render({ createRecognizer: () => null });
    session.pressMic();
    expect(mode()).toBe("minimised");
    expect(said).toEqual(["Getting the mic ready.", "Voice isn’t working right now. Tap me to try again, or tap here to type."]);
  });
});

describe("the mic press that is also the first tap", () => {
  it("stops the silent utterance that unlocked speech, then opens the mic", () => {
    unlockSpeech(); // the page's own listener for the first tap runs just before the button's
    session.pressMic();
    const [spoken] = output.speak.mock.invocationCallOrder;
    const [stopped] = output.cancel.mock.invocationCallOrder;
    const [opened] = mic.start.mock.invocationCallOrder;
    expect(spoken).toBeLessThan(stopped);
    expect(stopped).toBeLessThan(opened);
    expect(output.speaking).toBe(false);
  });
});

describe("a spoken turn while offline", () => {
  beforeEach(() => {
    session.pressMic();
    hear("kuch spicy veg");
    expect(mode()).toBe("thinking");
    render({ waiting: true }); // the chat could not send it
  });

  it("stops thinking and says that the message waits", () => {
    expect(session.snapshot().state).toMatchObject({ mode: "minimised", notice: "offline" });
    expect(said.at(-1)).toBe(OFFLINE);
  });

  it("does not open the mic for a second message, which would be lost", () => {
    session.pressGenie();
    session.pressBeside();
    session.pressMic();
    expect(mic.start).toHaveBeenCalledTimes(1); // only the first listen
    expect(said.at(-1)).toBe(OFFLINE);
  });

  it("thinks again once the message is sent", () => {
    render({ waiting: false, status: "submitted" });
    expect(mode()).toBe("thinking");
  });

  it("drops the notice if the message is cancelled", () => {
    render({ waiting: false });
    expect(session.snapshot().state).toMatchObject({ mode: "minimised", notice: null });
    session.pressGenie();
    expect(mode()).toBe("waking");
  });
});

describe("a spoken turn", () => {
  it("is sent once, marked as spoken", () => {
    session.pressMic();
    hear("kuch spicy veg");
    vi.runAllTimers();
    expect(options.sendMessage).toHaveBeenCalledTimes(1);
    expect(options.sendMessage).toHaveBeenCalledWith({ text: "kuch spicy veg", metadata: { at: expect.any(String), spoken: true } });
    expect(mode()).toBe("thinking");
    expect(said.at(-1)).toBe("Heard: kuch spicy veg. Genie is thinking.");
  });

  it("a tap on the genie finishes it with the words heard, even if the browser never answers", () => {
    session.pressMic();
    mic.onstart?.();
    mic.onresult?.(results(["kuch spicy", false]));
    session.pressGenie();
    expect(mic.stop).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(LISTEN_MS.endGrace);
    expect(sent()).toEqual(["kuch spicy"]);
  });

  it("the reply is read aloud, then the genie is quiet again", () => {
    session.pressMic();
    hear("kuch spicy veg");
    answer();
    expect(output.spoken.map(({ text }) => text)).toEqual(["Here are 3 picks under 300 rupees."]);
    expect(session.snapshot().state).toMatchObject({ mode: "minimised", speaking: true });
    output.finish();
    expect(session.snapshot().state).toMatchObject({ mode: "minimised", speaking: false });
  });

  it("does not claim to speak when the browser refuses", () => {
    output.allowed = false;
    session.pressMic();
    hear("kuch spicy veg");
    answer();
    expect(session.snapshot().state).toMatchObject({ mode: "minimised", speaking: false });
  });

  it("a failed reply can be tried again, without a second message", () => {
    session.pressMic();
    hear("kuch spicy veg");
    render({ status: "submitted" });
    render({ status: "error", errorText: "Please wait a minute and try again." });
    expect(session.snapshot().state).toMatchObject({ mode: "minimised", notice: "replyFailed" });
    expect(said.at(-1)).toBe("Please wait a minute and try again.");
    session.retry();
    expect(options.regenerate).toHaveBeenCalledTimes(1);
    expect(sent()).toHaveLength(1);
  });

  it("ends thinking when the request fails before it was ever seen running", () => {
    session.pressMic();
    hear("kuch spicy veg");
    render({ status: "error" });
    expect(session.snapshot().state).toMatchObject({ mode: "minimised", notice: "replyFailed" });
  });
});

describe("speech output and the microphone never run together", () => {
  it("a tap on the genie stops the speech before the microphone starts", () => {
    session.pressMic();
    hear("kuch spicy veg");
    answer();
    expect(output.speaking).toBe(true);
    const speakingAtStart: boolean[] = [];
    mic.start.mockImplementation(() => speakingAtStart.push(output.speaking));
    session.pressGenie();
    expect(speakingAtStart).toEqual([false]);
    expect(mode()).toBe("waking"); // the cancelled speech's late “error” changed nothing
  });

  it("nothing is read while the browser has not closed the microphone", () => {
    session.pressMic();
    mic.onresult?.(results(["kuch spicy veg", true])); // no end event yet
    answer();
    expect(output.speak).not.toHaveBeenCalled();
    expect(session.snapshot().state).toMatchObject({ mode: "minimised", speaking: false });
  });

  it("leaves speech output alone when it is quiet", () => {
    session.pressMic();
    expect(output.cancel).not.toHaveBeenCalled();
  });
});

describe("the yes hold", () => {
  beforeEach(() => {
    render({ messages: [bill] });
    session.pressMic();
    hear("haan");
  });

  it("waits 3 s, then sends the yes once", () => {
    expect(mode()).toBe("holdingYes");
    expect(said.at(-1)).toBe("Heard: ‘haan’. Placing your ₹269 order in 3 seconds. Cancel or Send now.");
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(sent()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent()).toEqual(["haan"]);
    vi.runAllTimers();
    expect(sent()).toHaveLength(1);
  });

  it("does not say it is placing an order when the bill on screen is out of date", () => {
    session.cancelHold();
    render({ yesCanPlace: false });
    session.pressGenie();
    hear("haan");
    expect(mode()).toBe("holdingYes");
    expect(said.at(-1)).toBe("Heard: ‘haan’. Sending your yes for ₹269 in 3 seconds. Cancel or Send now.");
  });

  it("sends a bare yes to another question at once, as an ordinary message", () => {
    session.cancelHold();
    render({ messages: [bill, { id: "u1", role: "user", parts: [] }, reply] });
    session.pressGenie();
    hear("haan");
    expect(mode()).toBe("thinking");
    expect(sent()).toEqual(["haan"]);
  });

  it("Send now sends once, and the timer does not send again", () => {
    session.sendHeldNow();
    vi.runAllTimers();
    expect(sent()).toEqual(["haan"]);
  });

  it("Cancel sends nothing", () => {
    session.cancelHold();
    vi.runAllTimers();
    expect(sent()).toEqual([]);
    expect(said.at(-1)).toBe("Not sent. Nothing was ordered.");
  });

  it("a tap elsewhere sends nothing and puts the yes in the text box", () => {
    session.pressBeside();
    vi.runAllTimers();
    expect(sent()).toEqual([]);
    expect(composer).toBe("haan");
  });

  it("hiding the page sends nothing", () => {
    session.pageHidden();
    vi.runAllTimers();
    expect(sent()).toEqual([]);
    expect(mode()).toBe("text");
  });

  it("the bill's own Yes replaces it", () => {
    render({ status: "submitted" });
    vi.runAllTimers();
    expect(sent()).toEqual([]);
    expect(mode()).toBe("thinking");
  });
});

describe("back to typing", () => {
  it("keeps what was typed, adds the words heard, and closes the microphone", () => {
    composer = "veg only";
    session.pressMic();
    mic.onresult?.(results(["kuch spicy", false]));
    session.pressBeside();
    expect(mic.abort).toHaveBeenCalled();
    expect(composer).toBe("veg only kuch spicy");
    expect(sent()).toEqual([]);
    expect(said.at(-1)).toBe("Back to typing. Your words are in the box, not sent.");
    expect(session.snapshot().focus).toEqual({ target: "composer" });
  });

  it("the genie sinks for a moment, still showing the state it left", () => {
    session.pressMic();
    mic.onstart?.();
    session.pressBeside();
    expect(session.snapshot().closing?.mode).toBe("listening");
    vi.advanceTimersByTime(CLOSE_MS);
    expect(session.snapshot().closing).toBeNull();
  });

  it("is immediate with reduced motion, and for a typed key, which lands in the box", () => {
    session.pressMic();
    session.update(options, true);
    session.pressBeside();
    expect(session.snapshot().closing).toBeNull();

    session.update(options, false);
    session.pressMic();
    hear("");
    expect(mode()).toBe("minimised");
    session.typeKey("k");
    expect(session.snapshot().closing).toBeNull();
    expect(composer).toBe("k");
    expect(said.at(-1)).toBe("Back to typing.");
  });

  it("says when a reply left behind has landed", () => {
    session.pressMic();
    hear("kuch spicy veg");
    render({ status: "submitted" });
    session.pressBeside();
    expect(said.at(-1)).toBe(MIC_BUSY);
    render({ status: "ready", messages: [reply] });
    expect(said.at(-1)).toBe("Genie replied. The mic is ready.");
    expect(output.speak).not.toHaveBeenCalled();
  });
});

describe("the genie pressed while thinking", () => {
  it("says so until the reply lands", () => {
    session.pressMic();
    hear("kuch spicy veg");
    render({ status: "submitted" });
    session.pressGenie();
    expect(session.snapshot().stillThinking).toBe(true);
    expect(said.at(-1)).toBe("Still thinking.");
    render({ status: "ready", messages: [reply] });
    expect(session.snapshot().stillThinking).toBe(false);
  });
});

describe("leaving the screen", () => {
  it("closes the microphone, stops the speech and sends nothing later", () => {
    render({ messages: [bill] });
    session.pressMic();
    hear("haan");
    session.leave();
    vi.runAllTimers();
    expect(sent()).toEqual([]);
    session.pressGenie();
    expect(session.micMayBeOn).toBe(false);
  });
});
