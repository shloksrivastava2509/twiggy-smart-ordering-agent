import { DIET_WORD, type DietKind } from "./labels";
import styles from "./DietMark.module.css";

/**
 * A diet mark, always with its word (system.md 2.5): "Veg", "Non-veg", "Egg", or a
 * label such as "Jain". The mark is drawn on a white square, so it looks the same on
 * any background, and hidden from screen readers because the word says it.
 */
export function DietMark({ kind, label = DIET_WORD[kind] }: { kind: DietKind; label?: string }) {
  return (
    <span className={`${styles.diet} ${styles[kind]}`}>
      <svg className={styles.mark} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
        <rect className={styles.square} x="1" y="1" width="14" height="14" rx="2" />
        {kind === "veg" && <circle className={styles.symbol} cx="8" cy="8" r="3.6" />}
        {kind === "nonveg" && <path className={styles.symbol} d="M8 4.3l3.9 7H4.1z" />}
        {kind === "egg" && <ellipse className={styles.symbol} cx="8" cy="8.3" rx="2.9" ry="3.9" />}
      </svg>
      {label}
    </span>
  );
}
