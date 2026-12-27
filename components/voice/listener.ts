// One listen at a time: opens the browser's speech recognition, turns its callbacks into
// the machine's events, and runs the listen's timers (docs/design/genie-voice-plan.md 4.1).
//
// Each listen ends exactly once. Whatever the browser does (a late final result, only
// interim results, the final result twice, or no end at all), the machine gets one of
// final, recEnd, recError or silenceTimeout, and then nothing more from that listen.
// Every event carries the listenId it was made for, so the machine can also ignore a late one.
//
// No browser globals are used here: a function that makes a recognizer is passed in, so
// the tests can use a fake one. What Safari does, with sources: docs/build-notes.md, T18b.

import { repairHeard } from "./heard";

/** The browser's result list: each result has alternatives (we use the first) and isFinal. */
export type ResultListLike = ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;

/** The parts of SpeechRecognition that Genie uses. TypeScript's DOM types do not include it. */
export type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onresult: ((event: { results: ResultListLike }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

/** What a listen tells the machine (genie-machine.ts events; the session adds the waiting bill). */
export type ListenEvent =
  | { type: "recStart"; listenId: number }
  | { type: "interim"; listenId: number; text: string }
  | { type: "final"; listenId: number; text: string }
  | { type: "recEnd"; listenId: number }
  | { type: "recError"; listenId: number; code: string }
  | { type: "silenceTimeout"; listenId: number };

export const LISTEN_MS = {
  /** No words this long after the mic opened: "I didn't catch that". */
  silence: 8000,
  /**
   * This long after the last words, stop: Safari does not always stop by itself. Long enough
   * for it to do so first, because on iOS 27 a listen we cut short can leave later ones deaf.
   */
  afterWords: 3000,
  /** A listen never runs longer than this. */
  cap: 20000,
  /** Once the browser should be closing the mic, wait this long for its end, then end the listen ourselves. */
  endGrace: 1500,
};

/**
 * The words in a result list, and whether they are all final. Chrome sends one result
 * that grows. Safari may send several that each hold the whole transcript so far, so a
 * piece that starts with the words before it replaces them, and a repeat is dropped.
 */
export function joinResults(results: ResultListLike): { text: string; final: boolean } {
  let text = "";
  let final = results.length > 0;
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    final = final && result.isFinal;
    const piece = (result[0]?.transcript ?? "").trim();
    // With spaces around both, whole words are compared: "no" is not the start of "not".
    if (` ${piece} `.startsWith(` ${text} `) || text === "") text = piece;
    else if (!` ${text} `.endsWith(` ${piece} `)) text = `${text} ${piece}`.trim();
  }
  return { text: repairHeard(text), final };
}

type Run = {
  listenId: number;
  rec: RecognitionLike;
  emit: (event: ListenEvent) => void;
  /** The browser said the mic is on. */
  started: boolean;
  /** The browser is closing the mic, because we asked or because it is done. */
  stopping: boolean;
  /** The machine has had this listen's last event. */
  ended: boolean;
  heard: string;
  /** The next thing to give up on: silence, then a pause after words, then a missing end. */
  deadline?: ReturnType<typeof setTimeout>;
  cap?: ReturnType<typeof setTimeout>;
};

export class Listener {
  private run: Run | null = null;
  /**
   * A recognizer whose last listen has fully ended, kept for the next listen. A new
   * recognizer each time can make an iPhone ask for the microphone again.
   */
  private spare: RecognitionLike | null = null;

  constructor(private readonly make: () => RecognitionLike | null) {}

  /** Open the mic. Call it inside the tap, with nothing awaited before it. */
  start(listenId: number, lang: string, emit: (event: ListenEvent) => void): void {
    this.abort();
    const spare = this.spare;
    this.spare = null;
    if (spare && this.open(spare, listenId, lang, emit)) return;
    const fresh = this.make();
    if (fresh && this.open(fresh, listenId, lang, emit)) return;
    emit({ type: "recError", listenId, code: "start-failed" });
  }

  /** Stop listening and let the browser deliver the words heard. */
  stop(): void {
    const run = this.run;
    if (!run || run.stopping) return;
    this.expectEnd(run);
    try {
      run.rec.stop();
    } catch {
      // Already stopped: its end, or the deadline, finishes the listen.
    }
  }

  /** Stop listening and drop the words. Nothing more comes from this listen. */
  abort(): void {
    const run = this.run;
    if (!run) return;
    run.ended = true;
    this.close(run);
    // Still shutting down: it can be used again once it says it has ended.
    run.rec.onend = () => {
      run.rec.onend = null;
      this.spare ??= run.rec;
    };
    abortQuietly(run.rec);
  }

  /** True while the mic may be on, so speech output must wait. */
  get busy(): boolean {
    return this.run !== null;
  }

  // ---- Inside one listen ----

  /** Connect a recognizer to a new listen and start it. False if the browser refused. */
  private open(rec: RecognitionLike, listenId: number, lang: string, emit: (event: ListenEvent) => void): boolean {
    const run: Run = { listenId, rec, emit, started: false, stopping: false, ended: false, heard: "" };
    rec.lang = lang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.onstart = () => this.onStart(run);
    rec.onaudiostart = () => this.onStart(run);
    rec.onresult = (event) => this.onResult(run, event.results);
    rec.onerror = (event) => this.onError(run, event.error);
    rec.onend = () => this.onEnd(run);
    this.run = run;
    try {
      rec.start();
      return true;
    } catch {
      this.close(run);
      return false;
    }
  }

  private onStart(run: Run): void {
    if (run.started) return;
    run.started = true;
    // Timed from here, not from the tap, so a permission prompt does not count.
    this.setDeadline(run, LISTEN_MS.silence, () => {
      this.stop();
      this.finish(run, { type: "silenceTimeout", listenId: run.listenId });
    });
    run.cap = setTimeout(() => this.stop(), LISTEN_MS.cap);
    run.emit({ type: "recStart", listenId: run.listenId });
  }

  private onResult(run: Run, results: ResultListLike): void {
    if (run.ended) return; // a repeated final result, or results after the end
    this.onStart(run); // in case the browser sent no start
    const { text, final } = joinResults(results);
    if (final) {
      // The browser closes the mic by itself after its final words; no need to cut it off.
      this.expectEnd(run);
      this.finish(run, { type: "final", listenId: run.listenId, text: text || run.heard });
      return;
    }
    if (text === "" || text === run.heard) return;
    run.heard = text;
    if (!run.stopping) this.setDeadline(run, LISTEN_MS.afterWords, () => this.stop());
    run.emit({ type: "interim", listenId: run.listenId, text });
  }

  private onError(run: Run, code: string): void {
    this.expectEnd(run);
    // "aborted": the browser cut the listen short, and its end follows. The words so far count.
    if (code !== "aborted") this.finish(run, { type: "recError", listenId: run.listenId, code });
  }

  private onEnd(run: Run): void {
    this.close(run);
    this.spare = run.rec;
    this.finish(run, { type: "recEnd", listenId: run.listenId });
  }

  /** The mic is closing. If the browser never says it ended, end the listen and drop the recognizer. */
  private expectEnd(run: Run): void {
    run.stopping = true;
    this.setDeadline(run, LISTEN_MS.endGrace, () => {
      this.close(run);
      abortQuietly(run.rec);
      this.finish(run, { type: "recEnd", listenId: run.listenId });
    });
  }

  /** The listen's one last event. */
  private finish(run: Run, event: ListenEvent): void {
    if (run.ended) return;
    run.ended = true;
    run.emit(event);
  }

  /** Disconnect the recognizer and the timers, so nothing late can arrive. */
  private close(run: Run): void {
    this.run = null;
    clearTimeout(run.deadline);
    clearTimeout(run.cap);
    run.rec.onstart = null;
    run.rec.onaudiostart = null;
    run.rec.onresult = null;
    run.rec.onerror = null;
    run.rec.onend = null;
  }

  private setDeadline(run: Run, ms: number, act: () => void): void {
    clearTimeout(run.deadline);
    run.deadline = setTimeout(act, ms);
  }
}

function abortQuietly(rec: RecognitionLike): void {
  try {
    rec.abort();
  } catch {
    // Nothing to abort.
  }
}
