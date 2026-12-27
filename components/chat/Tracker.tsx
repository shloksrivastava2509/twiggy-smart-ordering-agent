"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import type { Order } from "@/lib/client/api";
import { ApiError } from "@/lib/client/fetch";
import { ClockIcon } from "./icons";
import { clockTime, rupees } from "./read/format";
import { trackerView } from "./read/tracker";
import { useFocusAfterLoss } from "./useFocusAfterLoss";
import styles from "./Tracker.module.css";

type Props = {
  order: Order;
  place: "board" | "inline";
  /** Cancels the order on the server; rejects with the ApiError if it refused. */
  onCancel: (orderId: string) => Promise<unknown>;
  /** Asks for the status again, after a cancel. */
  onChanged: () => void;
};

/** idle → asking ("Cancel this ₹269 order?") → cancelling → done, or refused when the kitchen started. */
type CancelStep = "idle" | "asking" | "cancelling" | "done" | "refused";

/** The live order: status word, five steps, what was ordered, and the cancel window (specs/chat.md 4.4). */
export function Tracker({ order, place, onCancel, onChanged }: Props) {
  const now = useNow(order.can_cancel);
  const [step, setStep] = useState<CancelStep>("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const view = trackerView(order, now);
  const word = useRef<HTMLParagraphElement>(null);
  const focusCare = useFocusAfterLoss(() => word.current);

  async function cancel() {
    setStep("cancelling");
    setProblem(null);
    try {
      await onCancel(order.order_id);
      setStep("done"); // the button stays away until the new status arrives
    } catch (err) {
      if (err instanceof ApiError && err.code === "CANNOT_CANCEL") setStep("refused");
      else {
        setStep("asking");
        setProblem(err instanceof Error ? err.message : "Could not cancel. Please try again.");
      }
    } finally {
      onChanged();
    }
  }

  const closed = !view.cancelled && (view.cancel?.kind === "closed" || step === "refused");
  return (
    <section
      className={`${styles.track} ${place === "inline" ? styles.inline : ""} ${view.cancelled ? styles.cancelled : ""}`}
      aria-label={`Order ${order.order_id}`}
      {...focusCare}
    >
      <p className="eyebrow">
        Order {order.order_id} · {order.restaurant.name}
      </p>
      <p ref={word} className={`${styles.word} cond`} tabIndex={-1} data-results-heading>
        {view.word}
      </p>
      <ol className={styles.segments} aria-label="Order progress">
        {view.segments.map((segment) => (
          <li key={segment.label} className={segment.done ? styles.done : styles.todo} aria-current={segment.current ? "step" : undefined}>
            <b>{segment.label}</b>
            <span>{segment.time}</span>
          </li>
        ))}
      </ol>
      {view.cancelled ? (
        <p>
          Cancelled{view.cancelledAt && ` at ${view.cancelledAt}`}. Nothing to pay.
        </p>
      ) : (
        <p>{view.summary}</p>
      )}

      {view.cancel?.kind === "open" && !closed && step !== "done" && (
        <div className={styles.cancelArea}>
          {step === "idle" ? (
            <Button variant="danger" onClick={() => setStep("asking")}>
              Cancel order{now > 0 && ` · ${view.cancel.secondsLeft} s left`}
            </Button>
          ) : (
            <>
              <p className={styles.ask}>Cancel this {rupees(order.breakdown.total)} order?</p>
              <div className={styles.askButtons}>
                <Button variant="danger" busy={step === "cancelling"} busyLabel="Cancelling…" onClick={cancel}>
                  Yes, cancel
                </Button>
                <Button variant="secondary" disabled={step === "cancelling"} onClick={() => setStep("idle")}>
                  Keep it
                </Button>
              </div>
              {problem && <Notice kind="problem">{problem}</Notice>}
            </>
          )}
        </div>
      )}
      {closed && (
        <p className={styles.closed}>
          <ClockIcon className={styles.clock} />
          <span>Cancel closed at {clockTime(order.cancel_deadline)}, when the kitchen started.</span>
        </p>
      )}
      <p className={styles.small}>Demo speed: the simulator runs the whole journey in about 3 minutes.</p>
    </section>
  );
}

/** The time in ms, ticking every second while `ticking` (for the countdown); 0 before the first tick. */
function useNow(ticking: boolean): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = ticking ? setInterval(tick, 1000) : undefined;
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [ticking]);
  return now;
}
