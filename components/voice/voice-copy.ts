// Every word Genie's voice mode shows or says, chosen from the machine's state
// (specs/genie-voice.md sections 4, 5 and 7). Pure functions, so they run in node tests.

import type { GenieState, Notice } from "./genie-machine";

/** The two languages the microphone listens in. */
export type VoiceLang = "en-IN" | "hi-IN";

/** The route's own words when a reply fails and the screen has no better ones (lib/genie/agent.ts). */
export const AI_BUSY = "Genie’s AI service is busy or not responding right now. Please try again in a minute.";

/** Under the composer, and announced, when the mic is pressed while a reply is still coming. */
export const MIC_BUSY = "Genie is still answering. The mic opens when the reply is done.";

/** While a message waits for the connection: under the composer, beside the genie, and announced. */
export const OFFLINE = "You’re offline. Your message will send when you’re back.";

const NOTICES: Record<Exclude<Notice, "replyFailed">, string> = {
  micBlocked: "Microphone is blocked. Allow it in your browser’s site settings, or type here.",
  noMic: "No microphone found. You can type instead.",
  notCaught: "I didn’t catch that. Tap me to try again.",
  voiceFailed: "Voice isn’t working right now. Tap me to try again, or tap here to type.",
  notSent: "Not sent. Nothing was ordered.",
  offline: OFFLINE,
};

/** Beside the genie when a reply failed. The reason stands in the chat, and is announced. */
const REPLY_FAILED = "I couldn’t answer that.";

/** A notice's words as announced. A failed reply gives the route's error text when the screen has it. */
export function noticeText(notice: Notice, errorText: string | null): string {
  return notice === "replyFailed" ? errorText || AI_BUSY : NOTICES[notice];
}

export function langName(lang: VoiceLang): "English" | "Hindi" {
  return lang === "hi-IN" ? "Hindi" : "English";
}

/** "₹2,424", with Indian grouping ("₹1,00,000"). */
export function rupees(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

// ---- The stage ----

/** What the stage's words area shows. `status` is the mono line; `notice` replaces both lines. */
export type StageWords = {
  status: string | null;
  /** The lime dot that blinks while listening. */
  blip: boolean;
  /** The arrow after "Tap Genie to talk", pointing at the genie. */
  arrow: boolean;
  hint: string | null;
  notice: string | null;
  /** Show Try again under the notice (a failed reply that is safe to resend). */
  retry: boolean;
};

type WordsContext = {
  lang: VoiceLang;
  canRetry: boolean;
  /** The genie was tapped while thinking: the status says so until the state changes. */
  stillThinking: boolean;
};

const QUIET: StageWords = { status: null, blip: false, arrow: false, hint: null, notice: null, retry: false };

export function stageWords(state: GenieState, context: WordsContext): StageWords {
  switch (state.mode) {
    case "text":
      return QUIET;
    case "waking":
      return { ...QUIET, status: "Getting the mic ready" };
    case "listening":
      return { ...QUIET, status: `Listening · ${langName(context.lang)}`, blip: true, hint: "Tap Genie when you’re done" };
    case "holdingYes":
      return { ...QUIET, status: "Nothing is sent yet", hint: "Tap anywhere else to stop and type" };
    case "thinking":
      return { ...QUIET, status: context.stillThinking ? "Still thinking" : "Genie is thinking", hint: "The answer appears above" };
    case "minimised":
      if (state.notice) {
        // The chat above has the reason, so here it is not repeated.
        if (state.notice === "replyFailed") return { ...QUIET, notice: REPLY_FAILED, retry: context.canRetry };
        return { ...QUIET, notice: NOTICES[state.notice] };
      }
      if (state.speaking) return { ...QUIET, status: "Speaking · tap Genie to talk" };
      return { ...QUIET, status: "Tap Genie to talk", arrow: true };
  }
}

/** The genie button's name, which follows the state (specs/genie-voice.md 4). */
export function genieLabel(state: GenieState): string {
  switch (state.mode) {
    case "holdingYes":
      return "Genie heard yes. Use Cancel or Send now";
    case "thinking":
      return "Genie is thinking";
    case "minimised":
    case "text":
      return "Talk to Genie again";
    default:
      return "Genie is listening. Press to finish";
  }
}

/** The band's visible words. Its accessible name stays "Type instead". */
export function bandText(state: GenieState): string {
  return state.mode === "minimised" ? "Tap here to type" : "Type instead";
}

/**
 * The yes hold's line, in two parts: "Heard: ‘haan’." and "Placing your ₹269 order in".
 * The count (3, 2, 1) follows. If this yes cannot place the order (the bill is out of date,
 * or above the limit and the server will ask for the amount first), the line says only that
 * the yes is being sent.
 */
export function holdLine(yesText: string, total: number, yesCanPlace = true): { heard: string; lead: string } {
  const lead = yesCanPlace ? `Placing your ${rupees(total)} order in` : `Sending your yes for ${rupees(total)} in`;
  return { heard: `Heard: ‘${yesText}’.`, lead };
}

/** The live caption, word by word. The last two are soft (grey), because they may still change. */
export function captionWords(heard: string): { word: string; soft: boolean }[] {
  const words = heard.split(/\s+/).filter(Boolean);
  return words.map((word, i) => ({ word, soft: i >= words.length - 2 }));
}

/** The caption's lang attribute: Devanagari is Hindi; Latin letters are read as Hinglish. */
export function captionLang(text: string): "hi" | "hi-Latn" {
  return /[\u0900-\u097F]/.test(text) ? "hi" : "hi-Latn";
}

/**
 * The text box after voice gives back words heard but not sent. Anything already typed
 * stays, and the words follow it after a space. A key typed while the genie is small is
 * added as it is.
 */
export function fillComposer(current: string, text: string, how: "words" | "key"): string {
  if (how === "key") return current + text;
  if (current.trim() === "") return text;
  return `${current.trimEnd()} ${text}`;
}

// ---- Announcements ----

type AnnounceContext = {
  lang: VoiceLang;
  errorText: string | null;
  /** False while a yes cannot place the bill on screen. */
  yesCanPlace?: boolean;
  /** Spoken words sent on this change, if any. */
  sent: string | null;
  /** Words went into the text box on the way back to text. */
  filled: boolean;
  /** The user went back to typing while a voice turn was still being answered. */
  leftWhileThinking: boolean;
};

/**
 * What the status region says when the machine moves from `before` to `after`, or null.
 * One string per change, because a second one straight after would replace the first.
 */
export function announcement(before: GenieState, after: GenieState, context: AnnounceContext): string | null {
  if (before === after) return null;
  switch (after.mode) {
    case "waking":
      return before.mode === "waking" ? null : "Getting the mic ready.";
    case "listening":
      return before.mode === "waking" ? `Listening, ${langName(context.lang)}. Tap Genie when you’re done.` : null;
    case "holdingYes": {
      if (before.mode === "holdingYes") return null;
      const { heard, lead } = holdLine(after.yesText, after.bill.total, context.yesCanPlace);
      return `${heard} ${lead} 3 seconds. Cancel or Send now.`;
    }
    case "thinking":
      if (before.mode === "thinking") return null;
      // The final words are read once, here, not word by word while they stream.
      if (context.sent && (before.mode === "listening" || before.mode === "waking")) return `Heard: ${context.sent}. Genie is thinking.`;
      return "Genie is thinking.";
    case "minimised":
      if (after.notice) return before.mode === "minimised" && before.notice === after.notice ? null : noticeText(after.notice, context.errorText);
      if (before.mode !== "thinking") return null;
      return after.speaking ? "Genie replied." : "Genie replied. Tap Genie to talk.";
    case "text":
      if (before.mode === "text") {
        // The reply the user left behind has landed: the mic works again.
        return before.busy && !after.busy && context.leftWhileThinking ? "Genie replied. The mic is ready." : null;
      }
      if (after.notice) return noticeText(after.notice, context.errorText);
      if (after.busy) return MIC_BUSY;
      return context.filled ? "Back to typing. Your words are in the box, not sent." : "Back to typing.";
  }
}
