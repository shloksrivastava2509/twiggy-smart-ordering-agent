"use client";

import { MicIcon } from "./icons";
import type { GenieVoice } from "./useGenieVoice";
import styles from "./MicButton.module.css";

/**
 * The lime mic in the composer (system.md 2.1, specs/genie-voice.md 4). It is not drawn
 * when the browser cannot listen. While a reply is coming it stays focusable but closed
 * (aria-disabled), and pressing it says why.
 */
export function MicButton({ voice, describedBy }: { voice: GenieVoice; describedBy?: string }) {
  if (!voice.available) return null;
  return (
    <button
      type="button"
      className={`${styles.mic} ${voice.micReturned ? styles.pop : ""}`}
      aria-label="Talk to Genie"
      aria-disabled={voice.micBusy || undefined}
      aria-describedby={describedBy}
      // The microphone must start inside this tap, so nothing here waits.
      onClick={voice.pressMic}
    >
      <MicIcon className={styles.icon} />
    </button>
  );
}
