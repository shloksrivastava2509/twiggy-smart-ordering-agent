// Stand-ins for the browser's speech recognition and speech output, for the voice tests.
import { vi } from "vitest";
import type { RecognitionLike } from "@/components/voice/listener";

/** Results as the browser lists them: [words, isFinal] for each. */
export function results(...list: [string, boolean][]) {
  return { results: list.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })) };
}

/** A recognizer the test drives by hand: rec.onresult?.(results(["haan", true])). */
export class HandRecognizer implements RecognitionLike {
  lang = "";
  continuous = true;
  interimResults = false;
  onstart: RecognitionLike["onstart"] = null;
  onaudiostart: RecognitionLike["onaudiostart"] = null;
  onresult: RecognitionLike["onresult"] = null;
  onerror: RecognitionLike["onerror"] = null;
  onend: RecognitionLike["onend"] = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();
}

type Utterance = { text: string; volume: number; onend: (() => void) | null; onerror: (() => void) | null };

/** window.speechSynthesis, as an iPhone behaves: silent refusal until it is allowed. */
export function stubSpeechOutput({ allowed }: { allowed: boolean }) {
  const output = {
    allowed,
    speaking: false,
    pending: false,
    spoken: [] as Utterance[],
    getVoices: () => [{ lang: "en-IN" }, { lang: "hi_IN" }],
    speak: vi.fn((utterance: Utterance) => {
      if (!output.allowed) return;
      output.spoken.push(utterance);
      output.speaking = true;
    }),
    cancel: vi.fn(() => {
      output.speaking = false;
      output.spoken.at(-1)?.onerror?.(); // browsers report a cancelled utterance as an error
    }),
    finish: () => {
      output.speaking = false;
      output.spoken.at(-1)?.onend?.();
    },
  };
  vi.stubGlobal("window", { speechSynthesis: output });
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      volume = 1;
      lang = "";
      onend = null;
      onerror = null;
      constructor(public text: string) {}
    },
  );
  return output;
}
