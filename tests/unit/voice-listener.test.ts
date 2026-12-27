// One listen (components/voice/listener.ts): which event each recognition callback
// produces, the timers, and that a listen ends exactly once whatever the browser does.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joinResults, LISTEN_MS, Listener, type ListenEvent } from "@/components/voice/listener";
import { HandRecognizer, results } from "./voice-fakes";

let made: HandRecognizer[];
let events: ListenEvent[];
let listener: Listener;

const ENDINGS = new Set(["final", "recEnd", "recError", "silenceTimeout"]);
const endings = () => events.filter((event) => ENDINGS.has(event.type));

function listen(listenId: number): HandRecognizer {
  listener.start(listenId, "en-IN", (event) => events.push(event));
  return made.at(-1)!;
}

beforeEach(() => {
  vi.useFakeTimers();
  made = [];
  events = [];
  listener = new Listener(() => {
    made.push(new HandRecognizer());
    return made.at(-1)!;
  });
});
afterEach(() => vi.useRealTimers());

describe("joinResults", () => {
  it("reads one growing result, as Chrome sends it", () => {
    expect(joinResults(results(["kuch spicy", false]).results)).toEqual({ text: "kuch spicy", final: false });
    expect(joinResults(results(["kuch spicy veg", true]).results)).toEqual({ text: "kuch spicy veg", final: true });
  });

  it("joins separate pieces, and is final only when all are", () => {
    expect(joinResults(results(["kuch spicy", true], [" veg khana", false]).results)).toEqual({ text: "kuch spicy veg khana", final: false });
  });

  it("does not repeat words when each result holds the whole transcript so far", () => {
    expect(joinResults(results(["kuch", true], ["kuch spicy", true], ["kuch spicy veg", true]).results).text).toBe("kuch spicy veg");
    expect(joinResults(results(["haan", true], ["haan", true]).results).text).toBe("haan");
  });

  it("compares whole words: “no” is not the start of “not spicy”", () => {
    expect(joinResults(results(["no", true], ["not spicy", true]).results).text).toBe("no not spicy");
    expect(joinResults(results(["butter roti", true], ["ti", true]).results).text).toBe("butter roti ti");
  });

  it("is empty and not final with no results", () => {
    expect(joinResults([])).toEqual({ text: "", final: false });
    expect(joinResults(results(["  ", false]).results).text).toBe("");
  });
});

describe("opening the mic", () => {
  it("starts the recognizer before start() returns, with the settings Safari needs", () => {
    const rec = listen(1);
    expect(rec.start).toHaveBeenCalledTimes(1);
    expect(rec).toMatchObject({ lang: "en-IN", continuous: false, interimResults: true });
  });

  it("says recStart once, from start or audiostart, whichever comes", () => {
    const rec = listen(1);
    rec.onaudiostart?.();
    rec.onstart?.();
    expect(events).toEqual([{ type: "recStart", listenId: 1 }]);
  });

  it("is an error when the browser has no recognizer or refuses to start", () => {
    new Listener(() => null).start(4, "en-IN", (event) => events.push(event));
    const refusing = new HandRecognizer();
    refusing.start.mockImplementation(() => {
      throw new Error("InvalidStateError");
    });
    const second = new Listener(() => refusing);
    second.start(5, "en-IN", (event) => events.push(event));
    expect(events).toEqual([
      { type: "recError", listenId: 4, code: "start-failed" },
      { type: "recError", listenId: 5, code: "start-failed" },
    ]);
    expect(second.busy).toBe(false);
  });
});

describe("what each callback produces", () => {
  it("interim words, only when they change", () => {
    const rec = listen(1);
    rec.onstart?.();
    rec.onresult?.(results(["kuch", false]));
    rec.onresult?.(results(["kuch", false]));
    rec.onresult?.(results(["kuch spicy", false]));
    expect(events.slice(1)).toEqual([
      { type: "interim", listenId: 1, text: "kuch" },
      { type: "interim", listenId: 1, text: "kuch spicy" },
    ]);
  });

  it("a final result, once, and lets the browser close the mic by itself", () => {
    const rec = listen(1);
    rec.onstart?.();
    rec.onresult?.(results(["haan", true]));
    rec.onresult?.(results(["haan", true])); // Safari can repeat it
    listener.stop(); // the machine asks for this after the final words
    expect(rec.stop).not.toHaveBeenCalled();
    rec.onend?.();
    expect(endings()).toEqual([{ type: "final", listenId: 1, text: "haan" }]);
  });

  it("keeps the words heard when the final result is empty", () => {
    const rec = listen(1);
    rec.onresult?.(results(["kuch spicy", false]));
    rec.onresult?.(results(["", true]));
    expect(endings()).toEqual([{ type: "final", listenId: 1, text: "kuch spicy" }]);
  });

  it("words before any start event still open the listen", () => {
    listen(1).onresult?.(results(["haan", true]));
    expect(events.map((event) => event.type)).toEqual(["recStart", "final"]);
  });

  it("recEnd when it ends with no final result (older iPhones)", () => {
    const rec = listen(1);
    rec.onresult?.(results(["kuch spicy", false]));
    rec.onend?.();
    expect(endings()).toEqual([{ type: "recEnd", listenId: 1 }]);
  });

  it.each(["not-allowed", "service-not-allowed", "audio-capture", "network", "no-speech"])("recError for %s, and not a second ending", (code) => {
    const rec = listen(1);
    rec.onerror?.({ error: code });
    rec.onend?.();
    expect(events).toEqual([{ type: "recError", listenId: 1, code }]);
  });

  it("an “aborted” from the browser counts as an end, with or without the end event", () => {
    const rec = listen(1);
    rec.onerror?.({ error: "aborted" });
    expect(events).toEqual([]);
    vi.advanceTimersByTime(LISTEN_MS.endGrace);
    expect(events).toEqual([{ type: "recEnd", listenId: 1 }]);
  });
});

describe("timers", () => {
  it("does not count the time a permission prompt takes", () => {
    const rec = listen(1);
    vi.advanceTimersByTime(60_000);
    expect(events).toEqual([]);
    rec.onstart?.();
    vi.advanceTimersByTime(LISTEN_MS.silence - 1);
    expect(endings()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(endings()).toEqual([{ type: "silenceTimeout", listenId: 1 }]);
    expect(rec.stop).toHaveBeenCalledTimes(1);
  });

  it("stops 3 s after the last words", () => {
    const rec = listen(1);
    rec.onstart?.();
    rec.onresult?.(results(["kuch", false]));
    vi.advanceTimersByTime(LISTEN_MS.afterWords - 1);
    rec.onresult?.(results(["kuch spicy", false]));
    vi.advanceTimersByTime(LISTEN_MS.afterWords - 1);
    expect(rec.stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(rec.stop).toHaveBeenCalledTimes(1);
  });

  it("stops after 20 s even if words keep coming", () => {
    const rec = listen(1);
    rec.onstart?.();
    for (let second = 1; second < 20; second++) {
      vi.advanceTimersByTime(1000);
      rec.onresult?.(results([`word ${second}`, false]));
    }
    expect(rec.stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(rec.stop).toHaveBeenCalledTimes(1);
  });

  it("ends the listen itself when the browser says nothing after stop()", () => {
    const rec = listen(1);
    rec.onresult?.(results(["kuch spicy", false]));
    listener.stop();
    expect(listener.busy).toBe(true);
    vi.advanceTimersByTime(LISTEN_MS.endGrace);
    expect(endings()).toEqual([{ type: "recEnd", listenId: 1 }]);
    expect(rec.abort).toHaveBeenCalled();
    expect(listener.busy).toBe(false);
  });

  it("closes the mic when the browser never ends after an error", () => {
    listen(1).onerror?.({ error: "not-allowed" });
    expect(listener.busy).toBe(true);
    vi.advanceTimersByTime(LISTEN_MS.endGrace);
    expect(listener.busy).toBe(false);
    expect(endings()).toHaveLength(1);
  });

  it("a final result after stop() is used, and only that", () => {
    const rec = listen(1);
    rec.onresult?.(results(["kuch", false]));
    listener.stop();
    vi.advanceTimersByTime(400);
    rec.onresult?.(results(["kuch spicy", true]));
    rec.onend?.();
    vi.runAllTimers();
    expect(endings()).toEqual([{ type: "final", listenId: 1, text: "kuch spicy" }]);
  });
});

describe("a listen that was left", () => {
  it("says nothing more after abort()", () => {
    const rec = listen(1);
    rec.onstart?.();
    const { onresult, onend } = rec;
    listener.abort();
    onresult?.(results(["late", true]));
    onend?.();
    vi.runAllTimers();
    expect(endings()).toEqual([]);
  });

  it("late events from an old recognizer keep the old listenId and never touch the new listen", () => {
    const first = listen(1);
    first.onstart?.();
    const lateResult = first.onresult;
    const second = listen(2);
    lateResult?.(results(["old words", true]));
    second.onstart?.();
    second.onresult?.(results(["new words", true]));
    expect(events.filter((event) => event.listenId === 2).at(-1)).toMatchObject({ type: "final", text: "new words" });
    expect(events.filter((event) => event.listenId === 1)).toEqual([{ type: "recStart", listenId: 1 }]);
  });

  it("uses a recognizer again only once it has ended", () => {
    const first = listen(1);
    listen(2); // first is aborted and still shutting down
    expect(made).toHaveLength(2);
    first.onend?.();
    made[1].onend?.();
    listen(3);
    expect(made).toHaveLength(2);
    expect(endings().map((event) => event.listenId)).toEqual([2]);
  });

  it("makes a new recognizer when the old one refuses to start again", () => {
    const first = listen(1);
    first.onend?.();
    first.start.mockImplementation(() => {
      throw new Error("InvalidStateError");
    });
    const second = listen(2);
    expect(second).not.toBe(first);
    second.onresult?.(results(["haan", true]));
    expect(events.at(-1)).toEqual({ type: "final", listenId: 2, text: "haan" });
  });
});
