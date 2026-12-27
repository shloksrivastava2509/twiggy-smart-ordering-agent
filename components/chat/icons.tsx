// The chat screen's line icons, drawn like the shared ones (system.md 3) and hidden from
// screen readers: the words next to them carry the meaning.

import { Icon } from "@/components/ui/icons";

type Props = { className?: string };

/** Circle with a slash: a step that was refused or blocked. */
export function BlockIcon({ className }: Props) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M5.8 5.8l12.4 12.4" />
    </Icon>
  );
}

export function ClockIcon({ className }: Props) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Icon>
  );
}

export function PinIcon({ className }: Props) {
  return (
    <Icon className={className}>
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </Icon>
  );
}

/** Send, and "on the board →". */
export function ArrowIcon({ className }: Props) {
  return (
    <Icon className={className}>
      <path d="M5 12h13M13 6l6 6-6 6" />
    </Icon>
  );
}

export function MicIcon({ className }: Props) {
  return (
    <Icon className={className}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </Icon>
  );
}

export function PlusIcon({ className }: Props) {
  return (
    <Icon className={className}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function MinusIcon({ className }: Props) {
  return (
    <Icon className={className}>
      <path d="M5 12h14" />
    </Icon>
  );
}

/** Remove from the tray. Not in the system's icon list; drawn in the same style (build-notes T15). */
export function TrashIcon({ className }: Props) {
  return (
    <Icon className={className}>
      <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5" />
    </Icon>
  );
}

/** The twig on a small lime tile, beside "GENIE" in a reply. */
export function GenieTile({ className }: Props) {
  return (
    <svg className={className} viewBox="0 0 22 22" width="22" height="22" aria-hidden="true" focusable="false">
      <rect width="22" height="22" rx="6" fill="var(--lime)" />
      <g transform="translate(3.5 3.5) scale(0.625)" fill="none" stroke="var(--ink)" strokeWidth="2.6" strokeLinecap="round">
        <path d="M12 22v-8.5M12 13.5C12 9.5 8.5 7.5 6.5 3M12 13.5c0-3.5 2.5-6 5.5-9.5" />
        <path d="M14.3 9.4c.4-2.6 2.6-4.3 5.6-4.4-.3 2.8-2.6 4.6-5.6 4.4z" fill="var(--ink)" stroke="none" />
      </g>
    </svg>
  );
}
