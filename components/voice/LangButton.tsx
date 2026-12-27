"use client";

import type { GenieVoice } from "./useGenieVoice";
import { langName, type VoiceLang } from "./voice-copy";
import styles from "./LangButton.module.css";

type Props = { voice: GenieVoice; lang: VoiceLang; onChange: (lang: VoiceLang) => void };

/**
 * The language the mic listens in: "EN" or "हिं" in the composer. Like the mic, it is not
 * drawn when the browser cannot listen. In voice mode the composer is away, so the
 * language cannot change during a listen.
 */
export function LangButton({ voice, lang, onChange }: Props) {
  if (!voice.available) return null;
  return (
    <button
      type="button"
      className={styles.lang}
      aria-label={`Voice language: ${langName(lang)}. Switch`}
      onClick={() => onChange(lang === "en-IN" ? "hi-IN" : "en-IN")}
    >
      {lang === "en-IN" ? <span className={styles.word}>EN</span> : <span lang="hi">हिं</span>}
    </button>
  );
}
