// What counts as "tap anywhere else" in voice mode (lead amendments G1 and G2): a tap on
// empty space or plain text goes back to typing. Controls keep their own job, and
// scrolling, dragging and selecting text are not taps. The hook listens once on the
// document and describes each press; these pure functions decide.

/**
 * Elements that do their own job when tapped. A tap inside one never leaves voice mode.
 * Dialogs are included: a tap inside the tray sheet belongs to the sheet. A bare tabindex
 * is not: Twiggy's controls are native elements (system.md 2), and a scrolling area made
 * focusable for the keyboard is still empty space.
 */
export const CONTROL_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "select",
  "textarea",
  "label",
  "summary",
  "dialog",
  "video",
  "audio",
  "[contenteditable]:not([contenteditable='false'])",
  "[role='button']",
  "[role='link']",
  "[role='checkbox']",
  "[role='radio']",
  "[role='switch']",
  "[role='tab']",
  "[role='menuitem']",
  "[role='option']",
  "[role='slider']",
  "[aria-modal='true']",
].join(", ");

/** A finger or pointer that moves further than this between down and up is dragging. */
export const TAP_SLOP_PX = 8;

/** One finished press, described by the hook from its pointer events. */
export type Press = {
  /** It started or ended on a control (CONTROL_SELECTOR matched the target or an ancestor). */
  onControl: boolean;
  /** Distance in px between where it went down and where it came up. */
  moved: number;
  /** The page was still moving from a flick when it went down, so it only stopped the scroll. */
  stoppedScroll: boolean;
  /** The browser took the press over, for a scroll or a long-press menu. */
  cancelled: boolean;
  /** Text was selected when it went down (the press clears it) or when it came up (the press made it). */
  selecting: boolean;
  /** 0 is the main button, and every touch. */
  button: number;
  /** Something on the page already handled it. */
  defaultPrevented: boolean;
};

/** True if the press is a tap on empty space or plain text. */
export function isBesideTap(press: Press): boolean {
  if (press.button !== 0 || press.defaultPrevented) return false;
  if (press.onControl) return false;
  if (press.cancelled || press.stoppedScroll || press.moved > TAP_SLOP_PX) return false;
  return !press.selecting;
}

/** One key press, described by the hook. */
export type KeyPress = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  /** A key that is part of an input method's word (Hindi typing). */
  isComposing: boolean;
  defaultPrevented: boolean;
  /** Focus is in a text field, select or editable area, which takes the key itself. */
  inField: boolean;
  /** Focus is in a dialog, or a menu is open: Esc closes that. */
  inDialog: boolean;
};

/** One letter (with its Hindi vowel signs), digit or symbol. Names such as "Enter" are longer. */
const ONE_CHARACTER = /^(.|\p{L}\p{M}+)$/u;

/**
 * What a key does in voice mode: Esc goes back to typing like a tap elsewhere; a key that
 * types a character, while the genie is small, goes back to typing with that character.
 * Space is left alone: it presses buttons and scrolls the page, and no message starts with it.
 */
export function keyAction(press: KeyPress, genieSmall: boolean): "beside" | "type" | null {
  if (press.defaultPrevented || press.isComposing || press.inDialog) return null;
  if (press.key === "Escape") return "beside";
  if (!genieSmall || press.inField) return null;
  if (press.ctrlKey || press.metaKey || press.altKey) return null;
  return press.key !== " " && ONE_CHARACTER.test(press.key) ? "type" : null;
}
