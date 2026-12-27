"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/Button";
import { GenieCharacter } from "./GenieCharacter";
import { HoldStrip } from "./HoldStrip";
import { ArrowIcon, KeysIcon } from "./icons";
import { usePhone, useReducedMotion } from "./media";
import { morphStart, poseFor, RISE_STEPS, type Pose, type RiseStep } from "./poses";
import { useKeepFocus } from "./useKeepFocus";
import type { GenieVoice } from "./useGenieVoice";
import { captionLang, captionWords, type StageWords } from "./voice-copy";
import styles from "./GenieStage.module.css";

/**
 * Voice mode in the dock, in the composer's place (specs/genie-voice.md 2): the live
 * caption or the yes hold, the status words, the "Type instead" band, and the genie, who
 * is the button to talk and to finish. Put it directly inside the dock.
 */
export function GenieStage({ voice }: { voice: GenieVoice }) {
  const { shown, genieRef } = voice;
  const phone = usePhone();
  const reducedMotion = useReducedMotion();
  const holding = voice.hold !== null;
  const small = shown.mode === "minimised" || (holding && phone);

  const [firstListen] = useState(shown.listenId);
  const step = useRiseStep(shown.listenId);
  const pose = poseFor(shown, { step, fromSmall: shown.listenId !== firstListen, closing: voice.closing, phone, reducedMotion });

  const figure = useRef<HTMLSpanElement>(null);
  useMorphFromMic(figure, genieRef, voice.micBox, reducedMotion);
  usePoseFade(figure, pose, reducedMotion);

  return (
    <div className={styles.stage} data-small={small || undefined} data-holding={holding || undefined}>
      {shown.mode === "listening" && shown.heard !== "" && <Caption heard={shown.heard} />}
      {voice.hold && (
        <HoldStrip line={voice.hold} onCancel={voice.cancelHold} onSend={voice.sendHeldNow} genieRef={genieRef} />
      )}
      <Words words={voice.words} onRetry={voice.retry} genieRef={genieRef} />
      <button type="button" className={styles.band} onClick={voice.pressBand}>
        <KeysIcon className={styles.bandIcon} />
        <span className={styles.bandText}>{voice.bandText}</span>
      </button>
      <button
        ref={genieRef}
        type="button"
        className={styles.genie}
        aria-label={voice.genieLabel}
        data-tapped={voice.tapped || undefined}
        onClick={voice.pressGenie}
      >
        <span ref={figure} className={styles.figure}>
          <GenieCharacter pose={pose} />
        </span>
      </button>
    </div>
  );
}

/** The words heard so far. Hidden from screen readers while they stream: the final words are announced once. */
function Caption({ heard }: { heard: string }) {
  return (
    <p className={styles.caption} lang={captionLang(heard)} aria-hidden="true">
      <span>
        {captionWords(heard).map(({ word, soft }, i) => (
          // Each word keeps its place, so only a new word fades in.
          <span key={i} className={soft ? `${styles.word} ${styles.soft}` : styles.word}>
            {word}{" "}
          </span>
        ))}
      </span>
    </p>
  );
}

type WordsProps = { words: StageWords; onRetry: () => void; genieRef: RefObject<HTMLButtonElement | null> };

function Words({ words, onRetry, genieRef }: WordsProps) {
  return (
    <div className={styles.words}>
      {words.status && (
        <p className={styles.status}>
          {words.blip && <span className={styles.blip} aria-hidden="true" />}
          <span>
            {words.status}
            {words.arrow && <ArrowIcon className={styles.arrow} />}
          </span>
        </p>
      )}
      {words.hint && <p className={styles.hint}>{words.hint}</p>}
      {words.notice && <p className={styles.notice}>{words.notice}</p>}
      {words.retry && <Retry onRetry={onRetry} genieRef={genieRef} />}
    </div>
  );
}

function Retry({ onRetry, genieRef }: Omit<WordsProps, "words">) {
  const box = useRef<HTMLDivElement>(null);
  useKeepFocus(box, genieRef);
  return (
    <div ref={box}>
      <Button variant="strong-outline" className={styles.retry} onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

/** Counts through the morph's steps after each opening of the mic. */
function useRiseStep(listenId: number): RiseStep {
  const [reached, setReached] = useState<{ listenId: number; step: RiseStep }>({ listenId, step: 0 });
  useEffect(() => {
    const timers = RISE_STEPS.map(({ step, at }) => setTimeout(() => setReached({ listenId, step }), at));
    return () => timers.forEach(clearTimeout);
  }, [listenId]);
  return reached.listenId === listenId ? reached.step : 0;
}

/** When the stage opens: the genie grows out of the mic's own spot (specs/genie-voice.md 6). */
function useMorphFromMic(
  figure: RefObject<HTMLElement | null>,
  genieRef: RefObject<HTMLButtonElement | null>,
  micBox: RefObject<DOMRect | null>,
  reducedMotion: boolean,
): void {
  const still = useRef(reducedMotion);
  useLayoutEffect(() => {
    if (still.current || !figure.current || !genieRef.current || !micBox.current) return;
    // The button's box is the figure's box at rest.
    const from = morphStart(micBox.current, genieRef.current.getBoundingClientRect());
    const spring = getComputedStyle(figure.current).getPropertyValue("--spring").trim();
    const morph = figure.current.animate({ transform: [from, "none"] }, { duration: 480, easing: spring });
    return () => morph.cancel();
  }, [figure, genieRef, micBox]);
}

/** Reduced motion: a pose change is a 100ms fade, with nothing moving. */
function usePoseFade(figure: RefObject<HTMLElement | null>, pose: Pose, reducedMotion: boolean): void {
  useLayoutEffect(() => {
    if (reducedMotion) figure.current?.animate({ opacity: [0.4, 1] }, { duration: 100 });
  }, [figure, pose, reducedMotion]);
}
