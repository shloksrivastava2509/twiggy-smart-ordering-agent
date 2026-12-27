// Genie's voice mode as one object, without React: it holds the machine's state
// (genie-machine.ts), runs what each step asks for (open the mic, send, speak, ...) and
// tells the screen when something changed. useGenieVoice connects it to React and to the
// page's taps and keys.
//
// It is not React state because the mic must start inside the tap itself (Safari refuses a
// start that comes later): press → machine → recognizer.start() all happen in one call,
// and React draws afterwards.

import type { ChatStatus, UIMessage } from "ai";
import {
  genieReducer,
  initialGenieState,
  type GenieEffect,
  type GenieEvent,
  type GenieState,
} from "./genie-machine";
import { Listener, type ListenEvent, type RecognitionLike } from "./listener";
import { CLOSE_MS } from "./poses";
import { cancelSpeech, createRecognition, speak } from "./speech";
import { announcement, fillComposer, MIC_BUSY, OFFLINE, type VoiceLang } from "./voice-copy";
import { previewPending, speakable } from "./voice-text";

/** The spoken yes waits this long before it is sent (plan D11). */
export const HOLD_MS = 3000;

/** What voice mode needs from the chat screen. The first four have useChat's names. */
export type VoiceOptions = {
  status: ChatStatus;
  /** Read for a waiting bill, and for the reply to read aloud. */
  messages: readonly UIMessage[];
  /** useChat's sendMessage, or the screen's own wrapper around it. */
  sendMessage: (message: { text: string; metadata: { at: string; spoken: true } }) => unknown;
  /** Try again after a failed reply. */
  regenerate: () => unknown;
  /** Changes the composer's text. React's state setter fits. */
  setComposerText: (update: (current: string) => string) => void;
  /** Moves focus to the composer's text box. */
  focusComposer: () => void;
  /** The language to listen in. */
  lang: VoiceLang;
  /** Says a line in the screen's one polite status region. */
  announce: (text: string) => void;
  /** The route's error text when status is "error". */
  errorText?: string | null;
  /** False when resending the failed turn is not safe; Try again is then not offered. */
  canRetry?: boolean;
  /**
   * False while a yes cannot place the bill on screen: it is out of date, or the server will
   * ask for the amount first. The yes hold then says that the yes is being sent, not that an
   * order is being placed.
   */
  yesCanPlace?: boolean;
  /** A message waits for the connection. Until it is sent or cancelled the mic stays closed. */
  waiting?: boolean;
  /** Called when a voice turn is answered, to show the start of the reply. */
  scrollToReply?: () => void;
  /** Makes a recognizer. The browser's own by default; /voice-check passes a scripted fake. */
  createRecognizer?: () => RecognitionLike | null;
};

/** What the screen draws. A new object on every change, so React can compare it. */
export type VoiceView = {
  state: GenieState;
  /** The voice state being left: still drawn for a moment while the genie sinks and the lid closes. */
  closing: GenieState | null;
  /** Voice mode has been left at least once, so the mic pops in as it comes back. */
  micReturned: boolean;
  /** The genie was tapped while thinking. */
  stillThinking: boolean;
  /** Where focus should go once React has drawn this. A new object for each request. */
  focus: { target: "genie" | "composer" } | null;
};

export const INITIAL_VIEW: VoiceView = {
  state: initialGenieState,
  closing: null,
  micReturned: false,
  stillThinking: false,
  focus: null,
};

function isRunning(status: ChatStatus): boolean {
  return status === "submitted" || status === "streaming";
}

export class VoiceSession {
  private view = INITIAL_VIEW;
  private readonly watchers = new Set<() => void>();
  private readonly listener: Listener;
  private readonly queue: GenieEvent[] = [];
  private holdTimer: ReturnType<typeof setTimeout> | undefined;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;
  /** The user went back to typing while a voice turn was still being answered. */
  private leftWhileThinking = false;

  constructor(
    private options: VoiceOptions,
    private reducedMotion = false,
  ) {
    this.listener = new Listener(() => (this.options.createRecognizer ?? createRecognition)());
  }

  /** The screen's newest values, handed over after every render. */
  update(options: VoiceOptions, reducedMotion: boolean): void {
    this.options = options;
    this.reducedMotion = reducedMotion;
  }

  // ---- For React's useSyncExternalStore ----

  subscribe = (watcher: () => void) => {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  };

  snapshot = () => this.view;

  // ---- What the user does ----

  /** The mic. While a reply is coming, or a message waits, it stays closed and says why. */
  pressMic = () => {
    if (this.view.state.busy || isRunning(this.options.status)) this.options.announce(MIC_BUSY);
    else if (this.options.waiting) this.options.announce(OFFLINE);
    else this.dispatch({ type: "micTap" });
  };

  pressGenie = () => {
    const { mode } = this.view.state;
    if (mode === "minimised" && this.options.waiting) return this.options.announce(OFFLINE);
    if (mode === "waking") this.options.announce("Getting the mic ready.");
    if (mode === "thinking") {
      this.change({ stillThinking: true });
      this.options.announce("Still thinking.");
    }
    this.dispatch({ type: "genieTap" });
  };

  /** Empty space, the "Type instead" band, or Esc. */
  pressBeside = () => this.dispatch({ type: "besideTap" });

  /** A character typed while the genie is small. */
  typeKey = (key: string) => this.dispatch({ type: "printableKey", key });

  cancelHold = () => this.dispatch({ type: "holdCancel" });
  sendHeldNow = () => this.dispatch({ type: "sendNow" });
  retry = () => {
    this.options.regenerate();
  };

  // ---- What the page and the chat do ----

  pageHidden = () => this.dispatch({ type: "pageHidden" });

  /** The mic may be on, so speech output must wait. */
  get micMayBeOn(): boolean {
    return this.listener.busy;
  }

  /** Call on every change of useChat's status. */
  chatStatusChanged(): void {
    const { status, messages } = this.options;
    const last = messages.at(-1);
    const replyText = status === "ready" && last?.role === "assistant" ? speakable(last) : "";
    // A request can fail before React ever shows it running. The machine ends thinking only
    // after a running request, so it is told about one first.
    if (status === "error" && !this.view.state.busy) this.dispatch({ type: "chatStatus", status: "submitted" });
    this.dispatch({ type: "chatStatus", status, replyText });
  }

  /** Call when a message starts or stops waiting for the connection. */
  waitingChanged(): void {
    this.dispatch({ type: "messageWaits", waits: this.options.waiting ?? false });
  }

  /** The screen is going away: stop everything. */
  leave(): void {
    this.listener.abort();
    cancelSpeech();
    clearTimeout(this.holdTimer);
    clearTimeout(this.closeTimer);
  }

  // ---- The machine ----

  /** One event at a time: an effect can cause the next event before this one is finished. */
  private dispatch(event: GenieEvent): void {
    this.queue.push(event);
    if (this.queue.length > 1) return;
    while (this.queue.length > 0) {
      this.step(this.queue[0]);
      this.queue.shift();
    }
  }

  private step(event: GenieEvent): void {
    const before = this.view.state;
    const { state: after, effects } = genieReducer(before, event);
    if (after === before && effects.length === 0) return;

    this.change({ state: after, stillThinking: this.view.stillThinking && after.mode === "thinking" });
    this.timeTheHold(before, after);
    this.closeOrOpen(before, after, event);
    for (const effect of effects) this.run(effect, event);
    this.say(before, after, event, effects);
  }

  private run(effect: GenieEffect, cause: GenieEvent): void {
    const { options, listener } = this;
    switch (effect.type) {
      case "startRec":
        return listener.start(effect.listenId, options.lang, (event) => this.dispatch(this.withBill(event)));
      case "stopRec":
        return listener.stop();
      case "abortRec":
        return listener.abort();
      case "send":
        options.sendMessage({ text: effect.text, metadata: { at: new Date().toISOString(), spoken: true } });
        return;
      case "speak": {
        const done = () => this.dispatch({ type: "speechEnd" });
        // Speech output never runs while the mic may still be on.
        if (listener.busy || !speak(effect.text, done)) done();
        return;
      }
      case "cancelSpeech":
        return cancelSpeech();
      case "fillComposer": {
        const how = cause.type === "printableKey" ? "key" : "words";
        return options.setComposerText((current) => fillComposer(current, effect.text, how));
      }
      case "focus":
        return this.change({ focus: { target: effect.target } });
      case "scrollToReply":
        return options.scrollToReply?.();
    }
  }

  /** The words ending a listen carry the bill that waits for a yes at that moment. */
  private withBill(event: ListenEvent): GenieEvent {
    if (event.type !== "final" && event.type !== "recEnd") return event;
    return { ...event, bill: previewPending(this.options.messages) };
  }

  /** The yes hold: sent after 3 s unless something else happens first. */
  private timeTheHold(before: GenieState, after: GenieState): void {
    if (before.mode === after.mode) return;
    clearTimeout(this.holdTimer);
    if (after.mode !== "holdingYes") return;
    this.holdTimer = setTimeout(() => this.dispatch({ type: "holdElapsed", listenId: after.listenId }), HOLD_MS);
  }

  /** Back to text: the genie sinks first, unless motion is reduced or a typed key is waiting for the box. */
  private closeOrOpen(before: GenieState, after: GenieState, event: GenieEvent): void {
    if ((before.mode === "text") === (after.mode === "text")) return;
    clearTimeout(this.closeTimer);
    const sinks = after.mode === "text" && !this.reducedMotion && event.type !== "printableKey";
    this.change({ closing: sinks ? before : null, micReturned: true });
    if (sinks) this.closeTimer = setTimeout(() => this.change({ closing: null }), CLOSE_MS);
  }

  /** One line for the status region, chosen from the change of state. */
  private say(before: GenieState, after: GenieState, cause: GenieEvent, effects: GenieEffect[]): void {
    if (before.mode === "thinking" && after.mode === "text") this.leftWhileThinking = true;
    const { lang, errorText, yesCanPlace, announce } = this.options;
    const words = announcement(before, after, {
      lang,
      errorText: errorText ?? null,
      yesCanPlace,
      sent: effects.find((effect) => effect.type === "send")?.text ?? null,
      // A typed key is also put in the box, but it is not "your words".
      filled: cause.type !== "printableKey" && effects.some((effect) => effect.type === "fillComposer"),
      leftWhileThinking: this.leftWhileThinking,
    });
    if (words) announce(words);
    if (!after.busy && after.mode === "text") this.leftWhileThinking = false; // said once
  }

  private change(part: Partial<VoiceView>): void {
    this.view = { ...this.view, ...part };
    this.watchers.forEach((watcher) => watcher());
  }
}
