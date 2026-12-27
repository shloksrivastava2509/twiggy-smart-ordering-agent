"use client";

import { useCallback, useState } from "react";

/** What the screen last announced. `count` goes up each time, so the same words are read again. */
export type Status = { text: string; count: number };

/** The screen's one polite announcer (system.md 2.6): "Saved", "Copied", "Dairy and Egg are ticked". */
export function useStatus() {
  const [status, setStatus] = useState<Status>({ text: "", count: 0 });
  const announce = useCallback((text: string) => setStatus((last) => ({ text, count: last.count + 1 })), []);
  return { status, announce };
}

/** Render once per screen. A new key replaces the words, which screen readers hear as new. */
export function StatusRegion({ status }: { status: Status }) {
  return (
    <p role="status" className="sr-only">
      <span key={status.count}>{status.text}</span>
    </p>
  );
}
