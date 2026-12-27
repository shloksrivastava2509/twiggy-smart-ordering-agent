"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/Button";
import { usePhone, useReducedMotion } from "./media";
import { useKeepFocus } from "./useKeepFocus";
import styles from "./HoldStrip.module.css";

/** Put this attribute on the total of the bill, so phones can keep it in view during the hold. */
export const BILL_TOTAL = { "data-bill-total": "" };

type Props = {
  line: { heard: string; lead: string };
  onCancel: () => void;
  onSend: () => void;
  genieRef: RefObject<HTMLButtonElement | null>;
};

/**
 * A spoken yes to a bill waits here for 3 seconds before it is sent (plan D11). The
 * session sends it (voice-session.ts); this only shows the count.
 */
export function HoldStrip({ line, onCancel, onSend, genieRef }: Props) {
  const strip = useRef<HTMLDivElement>(null);
  const [seconds, setSeconds] = useState(3);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((left) => Math.max(1, left - 1)), 1000);
    return () => clearInterval(timer);
  }, []);
  useKeepFocus(strip, genieRef);
  useBillInView(strip);

  return (
    <div ref={strip} className={styles.strip} role="group" aria-label="Spoken yes">
      <p className={styles.line}>
        <b>{line.heard}</b> {line.lead} <span className={styles.count}>{seconds}</span>
      </p>
      <div className={styles.track} aria-hidden="true">
        {/* The animation drains it; with reduced motion this width steps down with the count. */}
        <div className={styles.bar} style={{ transform: `scaleX(${seconds / 3})` }} />
      </div>
      <div className={styles.buttons}>
        <Button variant="strong-outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={onSend}>Send now</Button>
      </div>
    </div>
  );
}

/** Phones: the total being confirmed sits 12px above the dock, never under the strip. */
function useBillInView(strip: RefObject<HTMLElement | null>): void {
  const phone = usePhone();
  const reducedMotion = useReducedMotion();
  useLayoutEffect(() => {
    const dock = strip.current?.parentElement?.parentElement; // strip → stage → dock
    const total = [...document.querySelectorAll("[data-bill-total]")].at(-1);
    if (!phone || !dock || !total) return;
    const wanted = dock.getBoundingClientRect().top - 12;
    window.scrollBy({ top: total.getBoundingClientRect().bottom - wanted, behavior: reducedMotion ? "auto" : "smooth" });
  }, [strip, phone, reducedMotion]);
}
