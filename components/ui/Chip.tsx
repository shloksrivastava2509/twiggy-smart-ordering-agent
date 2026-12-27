import type { ReactNode } from "react";
import styles from "./Chip.module.css";

/**
 * A small outlined fact: "Veg", "No peanut", "Under ₹300 all-in" (system.md 2.4, `fact`).
 * It is not a control; for a chip the user taps, use ChoiceGroup. Put several in a list.
 */
export function Chip({ children }: { children: ReactNode }) {
  return <span className={styles.chip}>{children}</span>;
}
