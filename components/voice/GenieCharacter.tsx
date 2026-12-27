import { useId } from "react";
import type { Pose } from "./poses";
import styles from "./GenieCharacter.module.css";

/**
 * Genie: one SVG whose parts never change. A pose is only transforms on those parts, set
 * by data-pose in GenieCharacter.module.css, so every move is the same creature moving
 * (specs/genie-voice.md 3; shapes from docs/design/assets/genie.svg). The button around
 * it carries the name; the drawing is hidden from screen readers.
 */
export function GenieCharacter({ pose, className }: { pose: Pose; className?: string }) {
  // The figure is clipped at the handi's rim, so the tail disappears into it.
  const clipId = `${useId()}-rim`;
  return (
    <svg className={`${styles.rig} ${className ?? ""}`} data-pose={pose} viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={clipId}>
          <rect x="-60" y="-60" width="320" height="204" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <g className={styles.genie}>
          <g className={styles.float}>
            {/* Body with its smoky tail, and the curl of smoke beside it */}
            <path
              className={styles.lime}
              d="M100 62C119 62 133 68 133 81C133 95 121 101 111 107C103 112 95 115 96 120C97 125 108 127 107 133C106 138 104 140 104 146L96 146C96 141 98 138 97 135C96 131 85 128 83 121C81 114 87 110 89 107C79 101 67 95 67 81C67 68 81 62 100 62Z"
            />
            <path className={styles.lime} d="M90 129C84 134 74 134 71 127C68 120 74 113 81 115C77 117 76 122 78 125C80 129 86 129 90 126Z" />
            <g className={styles.head}>
              <circle className={styles.lime} cx="100" cy="42" r="22" />
              <g className={styles.topknot}>
                <path
                  className={styles.lime}
                  d="M96 22C93 12 99 3 110 2C121 1 129 8 128 17C127 24 120 27 115 23C120 22 122 18 120 14C118 9 110 9 107 14C105 17 104 20 104 22Z"
                />
                <rect className={styles.ink} x="94" y="18" width="12" height="4.5" rx="2.25" />
              </g>
              <rect className={`${styles.ink} ${styles.brow} ${styles.browL}`} x="87" y="31.5" width="10" height="3.4" rx="1.7" />
              <rect className={`${styles.ink} ${styles.brow} ${styles.browR}`} x="103" y="31.5" width="10" height="3.4" rx="1.7" />
              <g className={`${styles.ink} ${styles.eyes}`}>
                <ellipse cx="92" cy="42" rx="3.6" ry="4.8" />
                <ellipse cx="108" cy="42" rx="3.6" ry="4.8" />
              </g>
              <g className={styles.mouthPose}>
                <path className={`${styles.ink} ${styles.mouth}`} d="M93 50H107C107 54.5 104 57 100 57C96 57 93 54.5 93 50Z" />
              </g>
            </g>
            {/* Each arm: the forearm sits inside the upper arm, so it turns with it */}
            <g className={`${styles.arm} ${styles.armL}`}>
              <rect className={styles.limb} x="69.5" y="69" width="13" height="27" rx="6.5" />
              <rect className={`${styles.limb} ${styles.fore} ${styles.foreL}`} x="70" y="85" width="12" height="32" rx="6" />
            </g>
            <g className={`${styles.arm} ${styles.armR}`}>
              <rect className={styles.limb} x="117.5" y="69" width="13" height="27" rx="6.5" />
              <rect className={`${styles.limb} ${styles.fore} ${styles.foreR}`} x="118" y="85" width="12" height="32" rx="6" />
            </g>
          </g>
        </g>
      </g>
      {/* Three dots turning above the head while thinking */}
      <g className={styles.dots}>
        <g className={styles.spin}>
          <circle className={styles.text} cx="156" cy="18" r="4.5" />
          <circle className={styles.text} cx="146.5" cy="34.5" r="4.5" />
          <circle className={styles.text} cx="165.5" cy="34.5" r="4.5" />
        </g>
      </g>
      {/* The steel handi: belly, shade, band and rim */}
      <path
        className={styles.text}
        d="M78 147C78 152 71 155 66 160C57 169 59 186 71 193C78 197 88 198 100 198C112 198 122 197 129 193C141 186 143 169 134 160C129 155 122 152 122 147Z"
      />
      <path className={styles.shade} d="M134 160C143 169 141 186 129 193C122 197 112 198 100 198C115 195 127 187 130 174C131 168 133 163 134 160Z" />
      <path className={styles.band} d="M61 170C80 177 120 177 139 170" />
      <rect className={styles.text} x="67" y="139" width="66" height="10" rx="5" />
      {/* The lid, which is the mic: same lime, same place */}
      <g className={`${styles.lime} ${styles.lid}`}>
        <path d="M72 139C73 130 86 125 100 125C114 125 127 130 128 139Z" />
        <circle cx="100" cy="120" r="5.5" />
      </g>
    </svg>
  );
}
