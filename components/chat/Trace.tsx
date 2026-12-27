"use client";

import { useState } from "react";
import { CheckIcon, ChevronIcon } from "@/components/ui/icons";
import { BlockIcon } from "./icons";
import type { TraceRow } from "./read/trace";
import { seconds, type StepTimes } from "./step-clock";
import styles from "./Conversation.module.css";

type Props = {
  rows: TraceRow[];
  times: StepTimes;
  /** The newest reply's trace is open; older ones fold (specs/chat.md 4.1). */
  newest: boolean;
  /** Nothing has arrived for a while: show one "Thinking…" row. */
  thinking: boolean;
};

/** "What Genie did": one plain row per tool call, inside a details element. */
export function Trace({ rows, times, newest, thinking }: Props) {
  const [open, setOpen] = useState(newest);
  const [wasNewest, setWasNewest] = useState(newest);
  // Opens or folds when this stops or starts being the newest reply. The user can still toggle it.
  if (wasNewest !== newest) {
    setWasNewest(newest);
    setOpen(newest);
  }

  const known = rows.map((row) => times.get(row.id)).filter((t) => t !== undefined);
  const total = known.length === rows.length && rows.length > 0 ? ` · ${seconds(known.reduce((a, b) => a + b, 0))}` : "";
  const steps = `${rows.length} ${rows.length === 1 ? "step" : "steps"}`;

  return (
    <details className={styles.trace} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={styles.traceSummary}>
        <span>
          What Genie did{rows.length > 0 && ` · ${steps}${total}`}
        </span>
        <ChevronIcon className={styles.chevron} />
      </summary>
      <ol className={styles.console}>
        {rows.map((row) => (
          <li key={row.id} className={row.status === "block" ? `${styles.row} ${styles.blocked}` : styles.row}>
            {row.status === "block" ? (
              <BlockIcon className={styles.blockIcon} />
            ) : row.status === "running" ? (
              <span className={styles.rowBlip} aria-hidden="true" />
            ) : (
              <CheckIcon className={styles.okIcon} />
            )}
            <span className={styles.label}>{row.label}</span>
            <span className={styles.ms}>{row.status === "running" ? "…" : formatTime(times.get(row.id))}</span>
            {row.result && <span className={styles.result}>{row.result}</span>}
            <span className={styles.call}>{row.call}</span>
          </li>
        ))}
        {thinking && rows.length === 0 && (
          <li className={styles.row}>
            <span className={styles.rowBlip} aria-hidden="true" />
            <span className={styles.label}>Thinking…</span>
          </li>
        )}
      </ol>
    </details>
  );
}

function formatTime(value: number | undefined): string {
  return value === undefined ? "" : seconds(value);
}
