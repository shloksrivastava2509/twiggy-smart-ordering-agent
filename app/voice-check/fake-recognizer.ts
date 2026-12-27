// A scripted stand-in for the browser's speech recognition. Each script copies one way a
// real browser behaves, so every state of the genie can be seen without a microphone.

import type { RecognitionLike } from "@/components/voice/listener";

export const SCRIPTS = {
  words: "Words, then a final result (Chrome)",
  interimOnly: "Words, never final (older iPhones)",
  noEnd: "Words, and no end after stop",
  slowPrompt: "Words, after a 3 s permission prompt",
  silence: "Silence",
  denied: "Microphone blocked",
  noMic: "No microphone",
  network: "Voice service fails",
} as const;

export type Script = keyof typeof SCRIPTS;

/** What the next listen will hear. */
export type Plan = { script: Script; sentence: string };

const ERRORS: Partial<Record<Script, string>> = { denied: "not-allowed", noMic: "audio-capture", network: "network" };

/** Makes recognizers that follow the newest plan, so it can change between two listens. */
export class FakeMic {
  constructor(private plan: Plan) {}

  use(plan: Plan): void {
    this.plan = plan;
  }

  recognizer = () => new FakeRecognizer(() => this.plan);
}

class FakeRecognizer implements RecognitionLike {
  lang = "";
  continuous = false;
  interimResults = false;
  onstart: RecognitionLike["onstart"] = null;
  onaudiostart: RecognitionLike["onaudiostart"] = null;
  onresult: RecognitionLike["onresult"] = null;
  onerror: RecognitionLike["onerror"] = null;
  onend: RecognitionLike["onend"] = null;

  private timers: ReturnType<typeof setTimeout>[] = [];
  private heard = "";
  private script: Script = "words";

  constructor(private readonly plan: () => Plan) {}

  start(): void {
    const { script, sentence } = this.plan();
    this.script = script;
    this.heard = "";
    const error = ERRORS[script];
    if (error) {
      this.after(700, () => {
        this.onerror?.({ error });
        this.end();
      });
      return;
    }
    const opened = script === "slowPrompt" ? 3000 : 250;
    this.after(opened, () => this.onstart?.());
    if (script === "silence") return;

    const words = sentence.split(" ");
    words.forEach((_, i) => {
      this.after(opened + 350 + i * 300, () => this.say(words.slice(0, i + 1).join(" "), false));
    });
    if (script === "words" || script === "slowPrompt") {
      this.after(opened + 350 + words.length * 300 + 700, () => this.stop());
    }
  }

  stop(): void {
    this.clear();
    if (this.script === "noEnd") return;
    this.after(200, () => {
      if (this.script !== "interimOnly" && this.heard) this.say(this.heard, true);
      this.end();
    });
  }

  abort(): void {
    this.clear();
    this.after(0, () => this.end());
  }

  private say(transcript: string, isFinal: boolean): void {
    this.heard = transcript;
    this.onresult?.({ results: [Object.assign([{ transcript }], { isFinal })] });
  }

  private end(): void {
    this.clear();
    this.onend?.();
  }

  private after(ms: number, act: () => void): void {
    this.timers.push(setTimeout(act, ms));
  }

  private clear(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }
}
