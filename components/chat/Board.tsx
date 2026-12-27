import type { ReactNode, Ref } from "react";
import styles from "./ChatScreen.module.css";

type Props = {
  /** The results of the reply on the board, or null for the empty board. */
  results: ReactNode;
  tray: ReactNode;
  /** The composer shows the mic, so the empty board may mention talking. */
  voice: boolean;
  ref: Ref<HTMLElement>;
};

/** The right side on laptops: Genie's newest results, with the tray at the bottom. Hidden on phones. */
export function Board({ results, tray, voice, ref }: Props) {
  return (
    <section ref={ref} className={styles.board} aria-label="Board">
      <div className={styles.boardInner}>
        {results ?? (
          <div className={styles.empty}>
            <p className="eyebrow">The board</p>
            <h2 className={`${styles.emptyTitle} cond`}>Picks and bills land here</h2>
            <p className={styles.emptyText}>
              {voice ? "Tap the lime mic and talk, or type." : "Type to Genie."} Genie’s picks, your bill and your order show up on this
              side.
            </p>
          </div>
        )}
      </div>
      {tray}
    </section>
  );
}
