// The button looks, as class names. Kept apart from Button.tsx (a client component) so a
// server page can call buttonClass() for a link that should look like a button.

import styles from "./Button.module.css";

/** The looks in system.md 2.1. The mic and send buttons belong to the chat composer. */
export type ButtonVariant = "primary" | "secondary" | "strong-outline" | "danger" | "quiet" | "pill";

/** Height: lg 60, md 52, sm 44. Only primary and secondary come in sizes; the others have one. */
export type ButtonSize = "lg" | "md" | "sm";

/** For example `<Link className={buttonClass("pill")} href="/login">Log in</Link>`. */
export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md"): string {
  return `${styles.button} ${styles[variant]} ${styles[size]}`;
}

/** The two label layers Button uses for its busy label. */
export const busyLabelClass = { labels: styles.labels, hidden: styles.hidden };

/** The text inside a button, trimmed to its capitals so they sit in the middle. */
export const labelClass = styles.label;
