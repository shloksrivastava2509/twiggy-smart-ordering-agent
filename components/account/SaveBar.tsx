"use client";

import { Button } from "@/components/ui/Button";
import { AlertIcon, CheckIcon } from "@/components/ui/icons";
import styles from "./ProfileScreen.module.css";

export type SaveProblem = { text: string; loginLink?: boolean; attempt: number };

type Props = {
  /** "Saved" with a tick, and no buttons, for 3 s after a save. */
  justSaved: boolean;
  saving: boolean;
  /** Why the last save failed. `attempt` changes on each failed save, so a repeat is read out again. */
  problem: SaveProblem | null;
  onDiscard: () => void;
};

/**
 * The profile's one save bar (specs/profile.md 2), stuck to the bottom of the window while there
 * are unsaved changes. "Save changes" submits the profile form it sits in.
 */
export function SaveBar({ justSaved, saving, problem, onDiscard }: Props) {
  if (justSaved) {
    return (
      <div className={styles.bar} role="region" aria-label="Unsaved changes">
        <p className={styles.barText}>
          <CheckIcon />
          Saved
        </p>
      </div>
    );
  }

  return (
    <div className={styles.bar} role="region" aria-label="Unsaved changes">
      {problem ? (
        <p key={problem.attempt} className={`${styles.barText} ${styles.barProblem}`} role="alert">
          <AlertIcon className={styles.barIcon} />
          <span>
            {problem.text}
            {problem.loginLink && (
              <>
                {" "}
                <a href="/login?next=/profile">Log in again</a>
              </>
            )}
          </span>
        </p>
      ) : (
        <p className={styles.barText}>Unsaved changes</p>
      )}
      {/* Kept together, so on a narrow phone both buttons drop under the words as a pair. */}
      <div className={styles.barButtons}>
        <Button variant="quiet" onClick={onDiscard} disabled={saving}>
          Discard
        </Button>
        <Button type="submit" busy={saving} busyLabel="Saving…">
          Save changes
        </Button>
      </div>
    </div>
  );
}
