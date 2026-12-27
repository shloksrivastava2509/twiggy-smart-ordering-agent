// The voice mode's line icons (system.md 3: 24 view box, 2px stroke, round ends,
// currentColor), drawn with the shared Icon frame. Kept here so the chat and the shared
// icon files are not touched; they can move to components/ui/icons.tsx later.

import { Icon } from "@/components/ui/icons";

type IconProps = { className?: string };

export function MicIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </Icon>
  );
}

/** A keyboard, on the "Type instead" band. */
export function KeysIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7.5 14h9" />
    </Icon>
  );
}

/** Points from "Tap Genie to talk" to the genie. */
export function ArrowIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M5 12h13M13 6l6 6-6 6" />
    </Icon>
  );
}
