import styles from "./Logo.module.css";

/**
 * The Twiggy mark: a forked twig that also reads as a "Y", in ink on a lime tile,
 * then the word TWIGGY in condensed capitals. On phones only the tile shows, as in
 * the design. The name is always read out to screen readers. Wrap it in a link where
 * it should go home.
 */
export function Logo() {
  return (
    <span className={styles.logo}>
      <svg className={styles.mark} viewBox="0 0 34 34" width="34" height="34" aria-hidden="true" focusable="false">
        <rect className={styles.tile} width="34" height="34" rx="9" />
        <g transform="translate(5 5)">
          <path className={styles.twig} d="M12 22v-8.5M12 13.5C12 9.5 8.5 7.5 6.5 3M12 13.5c0-3.5 2.5-6 5.5-9.5" />
          <path className={styles.leaf} d="M14.3 9.4c.4-2.6 2.6-4.3 5.6-4.4-.3 2.8-2.6 4.6-5.6 4.4z" />
        </g>
      </svg>
      <span className={`${styles.word} cond`}>Twiggy</span>
    </span>
  );
}
