// Genie's voice mode as one pure function: genieReducer(state, event) returns the
// next state and a list of effects (open the mic, send a message, ...). The hook
// turns taps, browser events and timers into events, and runs the effects. Nothing
// here touches the browser, so every rule is tested in node.
// Rules: docs/design/genie-voice-plan.md section 2, with lead amendments G1 to G4.
//
// Two fields stop late or repeated events from doing harm:
// - listenId goes up by one each time the mic opens. Mic events and timers carry the
//   listenId they were made for, so one left over from an earlier listen is ignored.
// - busy is true while a chat request runs (useChat status submitted or streaming).
//   The mic does not open while busy, and "ready" or "error" ends thinking only if a
//   running request was seen first, so an old status cannot end it early.

import type { ChatStatus } from "ai";
import { needsYesHold, type PendingBill } from "./voice-text";

/** One line under the composer (text) or in the band (minimised). The UI holds the words. */
export type Notice =
  | "micBlocked" // permission denied
  | "noMic" // no microphone found
  | "notCaught" // no words heard
  | "voiceFailed" // any other recognition error
  | "notSent" // the yes hold was cancelled
  | "offline" // a message waits for the connection
  | "replyFailed"; // the chat request failed; the UI shows the route's error text and Try again

type Shared = { listenId: number; busy: boolean };

export type GenieState =
  | (Shared & { mode: "text"; notice: Notice | null })
  | (Shared & { mode: "waking" })
  | (Shared & { mode: "listening"; heard: string })
  | (Shared & { mode: "holdingYes"; yesText: string; bill: PendingBill })
  | (Shared & { mode: "thinking"; spoken: boolean }) // spoken: read the reply aloud when it comes
  | (Shared & { mode: "minimised"; notice: Notice | null; speaking: boolean });

type StateOf<M extends GenieState["mode"]> = Extract<GenieState, { mode: M }>;

export type GenieEvent =
  // Taps and keys
  | { type: "micTap" } // the mic in the text composer
  | { type: "genieTap" }
  | { type: "besideTap" } // empty space, plain text, the "Type instead" band, or Esc (G1)
  | { type: "printableKey"; key: string } // typed while minimised, with focus outside a field
  // Speech recognition. bill is previewPending(messages) when the words end.
  | { type: "recStart"; listenId: number }
  | { type: "interim"; listenId: number; text: string }
  | { type: "final"; listenId: number; text: string; bill: PendingBill | null }
  | { type: "recEnd"; listenId: number; bill: PendingBill | null }
  | { type: "recError"; listenId: number; code: string }
  // Timers in the hook
  | { type: "silenceTimeout"; listenId: number }
  | { type: "holdElapsed"; listenId: number }
  // The yes-hold strip
  | { type: "holdCancel" }
  | { type: "sendNow" }
  // Chat, speech output and the page. replyText is speakable(reply), read only on "ready".
  | { type: "chatStatus"; status: ChatStatus; replyText?: string }
  | { type: "messageWaits"; waits: boolean } // sent while offline: it waits for the connection
  | { type: "speechEnd" }
  | { type: "pageHidden" };

export type GenieEffect =
  | { type: "startRec"; listenId: number }
  | { type: "stopRec" } // stop and deliver the words heard
  | { type: "abortRec" } // stop and drop them
  | { type: "send"; text: string }
  | { type: "speak"; text: string }
  | { type: "cancelSpeech" }
  | { type: "fillComposer"; text: string }
  | { type: "focus"; target: "genie" | "composer" }
  | { type: "scrollToReply" };

export type GenieStep = { state: GenieState; effects: GenieEffect[] };

export const initialGenieState: GenieState = { mode: "text", notice: null, listenId: 0, busy: false };

const STOP_MIC: GenieEffect = { type: "stopRec" };
const ABORT_MIC: GenieEffect = { type: "abortRec" };
const CANCEL_SPEECH: GenieEffect = { type: "cancelSpeech" };
const FOCUS_COMPOSER: GenieEffect = { type: "focus", target: "composer" };

// ---- Small helpers ----

/** No change: the same state object, so React can skip a render. */
function ignore(state: GenieState): GenieStep {
  return { state, effects: [] };
}

function go(state: GenieState, effects: GenieEffect[] = []): GenieStep {
  return { state, effects };
}

function shared(state: GenieState): Shared {
  return { listenId: state.listenId, busy: state.busy };
}

function toText(state: GenieState, effects: GenieEffect[], notice: Notice | null = null): GenieStep {
  return go({ ...shared(state), mode: "text", notice }, effects);
}

function minimise(state: GenieState, notice: Notice | null, effects: GenieEffect[] = []): GenieStep {
  return go({ ...shared(state), mode: "minimised", notice, speaking: false }, effects);
}

/** Words heard but not sent go into the text box, unsent. */
function fillWith(words: string): GenieEffect[] {
  const text = words.trim();
  return text === "" ? [] : [{ type: "fillComposer", text }];
}

// ---- The reducer ----

export function genieReducer(state: GenieState, event: GenieEvent): GenieStep {
  if ("listenId" in event && event.listenId !== state.listenId) return ignore(state); // from an earlier listen
  if (event.type === "chatStatus") return onChatStatus(state, event.status, event.replyText ?? "");
  if (event.type === "messageWaits") return onMessageWaits(state, event.waits);

  switch (state.mode) {
    case "text":
      return event.type === "micTap" ? openMic(state, [{ type: "focus", target: "genie" }]) : ignore(state);
    case "waking":
    case "listening":
      return inListening(state, event);
    case "holdingYes":
      return inHoldingYes(state, event);
    case "thinking":
      return inThinking(state, event);
    case "minimised":
      return inMinimised(state, event);
  }
}

/** A new listen. Speech is cancelled first, so the mic cannot hear Genie (D12). */
function openMic(state: GenieState, extra: GenieEffect[] = []): GenieStep {
  if (state.busy) return ignore(state); // a reply is still coming; Send is disabled too
  const listenId = state.listenId + 1;
  return go({ mode: "waking", listenId, busy: false }, [CANCEL_SPEECH, { type: "startRec", listenId }, ...extra]);
}

function inListening(state: StateOf<"waking" | "listening">, event: GenieEvent): GenieStep {
  const heard = state.mode === "listening" ? state.heard : "";
  switch (event.type) {
    case "recStart":
      return state.mode === "waking" ? go({ ...shared(state), mode: "listening", heard: "" }) : ignore(state);
    case "interim":
      return go({ ...shared(state), mode: "listening", heard: event.text });
    case "genieTap":
      // "Done": stop() makes the browser deliver the final words, then end.
      return state.mode === "listening" ? go(state, [STOP_MIC]) : ignore(state);
    case "final":
      return wordsDone(state, event.text, event.bill);
    case "recEnd":
      // Safari can end without a final result; the last words heard then count.
      return wordsDone(state, heard, event.bill);
    case "silenceTimeout":
      // If words came just before the timer, the stop after the last words handles them.
      return heard.trim() === "" ? minimise(state, "notCaught", [STOP_MIC]) : ignore(state);
    case "recError":
      return onRecError(state, event.code);
    case "besideTap":
      return toText(state, [ABORT_MIC, ...fillWith(heard), FOCUS_COMPOSER]);
    case "pageHidden":
      return toText(state, [ABORT_MIC, ...fillWith(heard)]);
    default:
      return ignore(state);
  }
}

/**
 * The words are final. A yes to a waiting bill goes to the yes hold, never straight
 * to send (D11, G3). Anything else is sent. Stopping the mic is harmless if it has
 * already ended, and some browsers keep it open after the final words.
 */
function wordsDone(state: GenieState, words: string, bill: PendingBill | null): GenieStep {
  const text = words.trim();
  if (text === "") return minimise(state, "notCaught", [STOP_MIC]);
  if (bill !== null && needsYesHold(text, bill)) {
    return go({ ...shared(state), mode: "holdingYes", yesText: text, bill }, [STOP_MIC]);
  }
  return go({ ...shared(state), mode: "thinking", spoken: true }, [STOP_MIC, { type: "send", text }]);
}

function onRecError(state: GenieState, code: string): GenieStep {
  if (code === "not-allowed" || code === "service-not-allowed") return toText(state, [FOCUS_COMPOSER], "micBlocked");
  if (code === "audio-capture") return toText(state, [FOCUS_COMPOSER], "noMic");
  if (code === "no-speech") return minimise(state, "notCaught");
  return minimise(state, "voiceFailed");
}

function inHoldingYes(state: StateOf<"holdingYes">, event: GenieEvent): GenieStep {
  switch (event.type) {
    case "holdElapsed":
    case "sendNow":
      return go({ ...shared(state), mode: "thinking", spoken: true }, [{ type: "send", text: state.yesText }]);
    case "holdCancel":
      return minimise(state, "notSent");
    case "besideTap": // G4: a tap beside cancels the send
      return toText(state, [...fillWith(state.yesText), FOCUS_COMPOSER]);
    case "pageHidden": // nothing is sent while the user is away
      return toText(state, fillWith(state.yesText));
    default:
      return ignore(state);
  }
}

function inThinking(state: StateOf<"thinking">, event: GenieEvent): GenieStep {
  switch (event.type) {
    case "besideTap":
      // No abort: tools may already have changed the cart. The reply still arrives in the chat.
      return toText(state, [FOCUS_COMPOSER]);
    case "pageHidden":
      // Keep thinking, so the reply is shown when it comes, but do not read it aloud.
      return go({ ...state, spoken: false });
    default:
      // A tap on the genie changes nothing; the UI says "Still thinking".
      return ignore(state);
  }
}

function inMinimised(state: StateOf<"minimised">, event: GenieEvent): GenieStep {
  switch (event.type) {
    case "genieTap":
      return openMic(state);
    case "besideTap":
      return toText(state, [CANCEL_SPEECH, FOCUS_COMPOSER]);
    case "printableKey":
      return toText(state, [CANCEL_SPEECH, { type: "fillComposer", text: event.key }, FOCUS_COMPOSER]);
    case "speechEnd":
      return go({ ...state, speaking: false });
    case "pageHidden":
      return go({ ...state, speaking: false }, [CANCEL_SPEECH]);
    default:
      return ignore(state);
  }
}

// ---- Chat status ----

function onChatStatus(state: GenieState, status: ChatStatus, replyText: string): GenieStep {
  if (status === "submitted" || status === "streaming") {
    return state.busy ? ignore(state) : requestStarted(state);
  }
  // "ready" or "error"
  if (!state.busy) return ignore(state); // no request was seen running: an old status
  const idle = { ...state, busy: false };
  if (idle.mode !== "thinking") return go(idle);
  if (status === "error") return minimise(idle, "replyFailed");

  const speak = idle.spoken && replyText.trim() !== "";
  const effects: GenieEffect[] = [{ type: "scrollToReply" }];
  if (speak) effects.push({ type: "speak", text: replyText });
  return go({ ...shared(idle), mode: "minimised", notice: null, speaking: speak }, effects);
}

/**
 * A message waits for the connection: no reply is coming yet, so the genie stops thinking
 * and says so. When it is sent, or cancelled, the notice goes.
 */
function onMessageWaits(state: GenieState, waits: boolean): GenieStep {
  if (waits && state.mode !== "text") return minimise(state, "offline", [ABORT_MIC, CANCEL_SPEECH]);
  const noticeIsOld = !waits && state.mode === "minimised" && state.notice === "offline";
  return noticeIsOld ? go({ ...state, notice: null }) : ignore(state);
}

/**
 * A chat request started: a voice turn, a typed turn, or a control that sends a
 * message (the bill's Yes, Try again). In voice mode the genie thinks while it runs.
 */
function requestStarted(state: GenieState): GenieStep {
  if (state.mode === "text" || state.mode === "thinking") return go({ ...state, busy: true });
  const thinking: GenieState = { listenId: state.listenId, busy: true, mode: "thinking", spoken: false };
  if (state.mode === "waking" || state.mode === "listening") return go(thinking, [ABORT_MIC]);
  if (state.mode === "minimised") return go(thinking, [CANCEL_SPEECH]);
  return go(thinking); // holdingYes: the bill's own Yes sent it, so the hold must not send again
}
