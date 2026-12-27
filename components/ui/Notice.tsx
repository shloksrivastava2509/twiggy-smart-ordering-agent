import type { ReactNode } from "react";
import { AlertIcon } from "./icons";
import styles from "./Notice.module.css";

type Props = {
  /**
   * info: a quiet muted line. problem: a line in the text colour with a red icon.
   * box: a red-bordered box, for a form error or a refusal (system.md 2.6).
   */
  kind?: "info" | "problem" | "box";
  /**
   * "alert" only for a form error shown after submit, so it is read out at once. Other
   * notices are announced by the screen's one polite status region, not by themselves.
   */
  role?: "alert";
  /** Lets the screen move focus here, for example to the error box after a failed submit. */
  focusable?: boolean;
  children: ReactNode;
};

/** A short message with an icon. The words carry the meaning; the colour only supports it. */
export function Notice({ kind = "info", role, focusable, children }: Props) {
  return (
    <div className={`${styles.notice} ${styles[kind]}`} role={role} tabIndex={focusable ? -1 : undefined}>
      <AlertIcon className={styles.icon} />
      <div className={styles.body}>{children}</div>
    </div>
  );
}
