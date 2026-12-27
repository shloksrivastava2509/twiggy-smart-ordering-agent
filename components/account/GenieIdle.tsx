import styles from "./GenieIdle.module.css";

/**
 * The genie at rest, arms folded, in its handi: the "6 SMALL · IDLE" pose from
 * docs/design/assets/genie.svg, drawn still. The animated genie belongs to the chat screen.
 * Colours come from tokens through the CSS classes.
 */
export function GenieIdle({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 200 200" width="120" height="120" role="img" aria-label="Genie, arms folded">
      {/* Body with its smoky tail, and the curl beside it */}
      <path
        className={styles.lime}
        d="M100 62C119 62 133 68 133 81C133 95 121 101 111 107C103 112 95 115 96 120C97 125 108 127 107 133C106 138 104 140 104 146L96 146C96 141 98 138 97 135C96 131 85 128 83 121C81 114 87 110 89 107C79 101 67 95 67 81C67 68 81 62 100 62Z"
      />
      <path className={styles.lime} d="M90 129C84 134 74 134 71 127C68 120 74 113 81 115C77 117 76 122 78 125C80 129 86 129 90 126Z" />
      {/* Head, topknot with its band, brows, eyes and smile */}
      <circle className={styles.lime} cx="100" cy="42" r="22" />
      <path
        className={styles.lime}
        d="M96 22C93 12 99 3 110 2C121 1 129 8 128 17C127 24 120 27 115 23C120 22 122 18 120 14C118 9 110 9 107 14C105 17 104 20 104 22Z"
      />
      <rect className={styles.ink} x="94" y="18" width="12" height="4.5" rx="2.25" />
      <rect className={styles.ink} transform="rotate(-8 92 33)" x="87" y="31.5" width="10" height="3.4" rx="1.7" />
      <rect className={styles.ink} transform="rotate(8 108 33)" x="103" y="31.5" width="10" height="3.4" rx="1.7" />
      <ellipse className={styles.ink} cx="92" cy="42" rx="3.6" ry="4.8" />
      <ellipse className={styles.ink} cx="108" cy="42" rx="3.6" ry="4.8" />
      <path className={styles.ink} transform="translate(100 50) scale(0.85 0.8) translate(-100 -50)" d="M93 50H107C107 54.5 104 57 100 57C96 57 93 54.5 93 50Z" />
      {/* Folded arms: upper arm and forearm on each side */}
      <g transform="rotate(-14 76 74)">
        <rect className={styles.arm} x="69.5" y="69" width="13" height="27" rx="6.5" />
        <rect className={styles.arm} transform="rotate(-68 76 91)" x="70" y="85" width="12" height="32" rx="6" />
      </g>
      <g transform="rotate(14 124 74)">
        <rect className={styles.arm} x="117.5" y="69" width="13" height="27" rx="6.5" />
        <rect className={styles.arm} transform="rotate(84 124 91)" x="118" y="85" width="12" height="32" rx="6" />
      </g>
      {/* The steel handi: belly, shade, band and rim (the rim hides the end of the tail) */}
      <path
        className={styles.handi}
        d="M78 147C78 152 71 155 66 160C57 169 59 186 71 193C78 197 88 198 100 198C112 198 122 197 129 193C141 186 143 169 134 160C129 155 122 152 122 147Z"
      />
      <path className={styles.shade} d="M134 160C143 169 141 186 129 193C122 197 112 198 100 198C115 195 127 187 130 174C131 168 133 163 134 160Z" />
      <path className={styles.band} d="M61 170C80 177 120 177 139 170" />
      <rect className={styles.handi} x="67" y="139" width="66" height="10" rx="5" />
    </svg>
  );
}
