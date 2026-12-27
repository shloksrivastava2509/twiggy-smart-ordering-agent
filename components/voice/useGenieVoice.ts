"use client";

// The one hook that adds Genie's voice mode to a chat screen (docs/build-notes.md, T18b).
// VoiceSession does the work; this file connects it to React, to taps and keys anywhere
// on the page, and to focus. It returns everything GenieStage, MicButton and the composer draw.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { CONTROL_SELECTOR, isBesideTap, keyAction } from "./beside-tap";
import type { GenieState } from "./genie-machine";
import { useKeyboardInset } from "./keyboard-inset";
import { useReducedMotion, useSpeechSupport } from "./media";
import { unlockSpeech } from "./speech";
import { bandText, genieLabel, holdLine, MIC_BUSY, noticeText, stageWords, type StageWords } from "./voice-copy";
import { INITIAL_VIEW, VoiceSession, type VoiceOptions } from "./voice-session";

export type GenieVoice = {
  /** "voice": GenieStage takes the composer's place in the dock. */
  dockMode: "text" | "voice";
  /** Hide the phone's tray bar: Genie is large, or the yes hold needs the room. */
  hideTray: boolean;

  // ---- For the composer and MicButton ----
  /** The browser can listen. False on the server and in the first render; no mic is drawn then. */
  available: boolean;
  /** A reply is still coming, or a message waits for the connection, so the mic does not open. */
  micBusy: boolean;
  /** The mic has been away in voice mode, so it pops in when it is back. */
  micReturned: boolean;
  /** The line under the composer, or null. */
  textNotice: { kind: "info" | "problem"; text: string } | null;
  pressMic: (press: MouseEvent<HTMLButtonElement>) => void;

  // ---- For GenieStage ----
  /** The voice state to draw. While the stage closes, the one being left. */
  shown: GenieState;
  closing: boolean;
  words: StageWords;
  genieLabel: string;
  bandText: string;
  /** The yes hold's line, or null when there is no hold. */
  hold: { heard: string; lead: string } | null;
  /** The mic was tapped, not pressed with a key: the genie takes focus without showing the ring. */
  tapped: boolean;
  /** Where the mic was when it was pressed: the genie grows out of that place. */
  micBox: RefObject<DOMRect | null>;
  genieRef: RefObject<HTMLButtonElement | null>;
  pressGenie: () => void;
  pressBand: () => void;
  cancelHold: () => void;
  sendHeldNow: () => void;
  retry: () => void;
};

export function useGenieVoice(options: VoiceOptions): GenieVoice {
  const reducedMotion = useReducedMotion();
  const available = useSpeechSupport() || options.createRecognizer !== undefined;
  const [session] = useState(() => new VoiceSession(options));
  const { state, closing, micReturned, stillThinking, focus } = useSyncExternalStore(session.subscribe, session.snapshot, () => INITIAL_VIEW);
  const genieRef = useRef<HTMLButtonElement>(null);
  const micBox = useRef<DOMRect | null>(null);
  const [tapped, setTapped] = useTapped();

  const inVoice = state.mode !== "text";
  const dockMode = inVoice || closing ? "voice" : "text";

  useLayoutEffect(() => session.update(options, reducedMotion));
  useEffect(() => session.chatStatusChanged(), [session, options.status]);
  useEffect(() => session.waitingChanged(), [session, options.waiting]);
  useEffect(() => () => session.leave(), [session]);
  useBesideTaps(session, inVoice);
  useSpeechUnlock(session, available);
  useKeyboardInset();

  // Focus moves once the genie or the composer is on screen. A layout effect, so it runs in
  // the same turn as the drawing: Safari opens the keyboard only for focus that follows a tap.
  const focusDone = useRef(focus);
  const { focusComposer } = options;
  useLayoutEffect(() => {
    if (!focus || focus === focusDone.current) return;
    if (focus.target === "composer" && dockMode === "voice") return; // the genie is still sinking
    focusDone.current = focus;
    if (focus.target === "composer") focusComposer();
    else genieRef.current?.focus({ preventScroll: true });
  }, [focus, dockMode, focusComposer]);

  const shown = closing ?? state;
  const answering = state.busy || options.status === "submitted" || options.status === "streaming";
  return {
    dockMode,
    hideTray: dockMode === "voice" && shown.mode !== "minimised",
    available,
    micBusy: answering || (options.waiting ?? false),
    micReturned,
    textNotice: textNotice(state, answering && available),
    pressMic: (press) => {
      micBox.current = press.currentTarget.getBoundingClientRect();
      session.pressMic();
      setTapped(press.detail > 0); // 0 clicks: Enter, Space or a screen reader
    },
    shown,
    closing: closing !== null,
    words: stageWords(shown, { lang: options.lang, canRetry: options.canRetry ?? true, stillThinking }),
    genieLabel: genieLabel(shown),
    bandText: bandText(shown),
    hold:
      shown.mode === "holdingYes" ? holdLine(shown.yesText, shown.bill.total, options.yesCanPlace) : null,
    tapped,
    micBox,
    genieRef,
    pressGenie: session.pressGenie,
    pressBand: session.pressBeside,
    cancelHold: session.cancelHold,
    sendHeldNow: session.sendHeldNow,
    retry: session.retry,
  };
}

function textNotice(state: GenieState, answering: boolean): GenieVoice["textNotice"] {
  if (state.mode !== "text") return null;
  if (state.notice) return { kind: "problem", text: noticeText(state.notice, null) };
  return answering ? { kind: "info", text: MIC_BUSY } : null;
}

/**
 * Safari shows the focus ring when a script moves focus after a tap; other browsers do
 * not. True after a tap on the mic, until a key is used.
 */
function useTapped(): [boolean, (tapped: boolean) => void] {
  const [tapped, setTapped] = useState(false);
  useEffect(() => {
    if (!tapped) return;
    const onKey = () => setTapped(false);
    document.addEventListener("keydown", onKey, { once: true });
    return () => document.removeEventListener("keydown", onKey);
  }, [tapped]);
  return [tapped, setTapped];
}

/** A tap that lands this soon after the page last scrolled only stopped a flick. */
const FLICK_MS = 150;

function isControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(CONTROL_SELECTOR) !== null;
}

/** A menu that a button opened (chat/AccountMenu). The next Esc or tap outside only closes it. */
function menuIsOpen(): boolean {
  return document.querySelector("[popovertarget][aria-expanded='true']") !== null;
}

function textIsSelected(): boolean {
  return window.getSelection()?.isCollapsed === false;
}

/** While voice mode is on: a tap on empty space, Esc, a typed character, and the page being hidden. */
function useBesideTaps(session: VoiceSession, inVoice: boolean): void {
  useEffect(() => {
    if (!inVoice) return;
    let down: { x: number; y: number; onControl: boolean; selecting: boolean; stoppedScroll: boolean; cancelled: boolean } | null = null;
    let lastScroll = -Infinity;
    const genieSmall = () => session.snapshot().state.mode === "minimised";

    const onScroll = (event: Event) => {
      lastScroll = event.timeStamp;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary) return; // a second finger
      down = {
        x: event.clientX,
        y: event.clientY,
        onControl: isControl(event.target) || menuIsOpen(),
        selecting: textIsSelected(),
        // Only while the genie is small: in the other states the chat also scrolls by itself.
        stoppedScroll: genieSmall() && event.timeStamp - lastScroll < FLICK_MS,
        cancelled: false,
      };
    };
    const onPointerCancel = () => {
      if (down) down.cancelled = true;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!down || !event.isPrimary) return;
      const press = {
        onControl: down.onControl || isControl(event.target),
        moved: Math.hypot(event.clientX - down.x, event.clientY - down.y),
        stoppedScroll: down.stoppedScroll,
        cancelled: down.cancelled,
        selecting: down.selecting || textIsSelected(),
        button: event.button,
        defaultPrevented: event.defaultPrevented,
      };
      down = null;
      if (isBesideTap(press)) session.pressBeside();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const { key, ctrlKey, metaKey, altKey, isComposing, defaultPrevented } = event;
      const inField = target?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])") != null;
      const inDialog = target?.closest("dialog, [aria-modal='true']") != null || menuIsOpen();
      const action = keyAction({ key, ctrlKey, metaKey, altKey, isComposing, defaultPrevented, inField, inDialog }, genieSmall());
      if (!action) return;
      event.preventDefault();
      // Drawn at once: the next key must find the text box in place and focused.
      if (action === "type") flushSync(() => session.typeKey(key));
      else session.pressBeside();
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") session.pageHidden();
    };

    // Pointer events, not click: an iPhone may send no click for a tap on plain text.
    const listening = new AbortController();
    const { signal } = listening;
    document.addEventListener("scroll", onScroll, { capture: true, passive: true, signal });
    document.addEventListener("pointerdown", onPointerDown, { capture: true, signal });
    document.addEventListener("pointercancel", onPointerCancel, { capture: true, signal });
    document.addEventListener("pointerup", onPointerUp, { signal });
    document.addEventListener("keydown", onKeyDown, { signal });
    document.addEventListener("visibilitychange", onVisibility, { signal });
    window.addEventListener("pagehide", session.pageHidden, { signal });
    return () => listening.abort();
  }, [session, inVoice]);
}

/**
 * An iPhone reads replies aloud only after speech output was first started inside a tap.
 * The first tap anywhere does that, with a silent, empty utterance. If it is a tap on the
 * mic, this runs before the button's own click opens the mic: touchend comes before click,
 * and a capture listener on the document before the button's.
 */
function useSpeechUnlock(session: VoiceSession, available: boolean): void {
  useEffect(() => {
    if (!available) return;
    const listening = new AbortController();
    const onTap = () => {
      if (session.micMayBeOn) return;
      // A touch that scrolled is not a tap to the browser: it refuses, and the next one tries again.
      if (unlockSpeech()) listening.abort();
    };
    for (const type of ["touchend", "click", "keydown"]) {
      document.addEventListener(type, onTap, { capture: true, passive: true, signal: listening.signal });
    }
    return () => listening.abort();
  }, [session, available]);
}
