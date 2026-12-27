// What counts as a tap on empty space, and what a key does (components/voice/beside-tap.ts).
import { describe, expect, it } from "vitest";
import { CONTROL_SELECTOR, isBesideTap, keyAction, TAP_SLOP_PX, type KeyPress, type Press } from "@/components/voice/beside-tap";

const tap: Press = { onControl: false, moved: 0, stoppedScroll: false, cancelled: false, selecting: false, button: 0, defaultPrevented: false };

describe("isBesideTap", () => {
  it("is true for a still tap on empty space or plain text", () => {
    expect(isBesideTap(tap)).toBe(true);
    expect(isBesideTap({ ...tap, moved: TAP_SLOP_PX })).toBe(true); // a finger is never quite still
  });

  it.each<[string, Partial<Press>]>([
    ["a control", { onControl: true }],
    ["a drag", { moved: TAP_SLOP_PX + 1 }],
    ["a scroll or a long-press menu", { cancelled: true }],
    ["a tap that only stops a flick", { stoppedScroll: true }],
    ["selecting text, or clearing a selection", { selecting: true }],
    ["the right or middle button", { button: 2 }],
    ["a press something else handled", { defaultPrevented: true }],
  ])("is false for %s", (_, change) => {
    expect(isBesideTap({ ...tap, ...change })).toBe(false);
  });
});

describe("CONTROL_SELECTOR", () => {
  it.each(["a[href]", "button", "input", "select", "textarea", "label", "summary", "dialog"])("has %s", (selector) => {
    expect(CONTROL_SELECTOR.split(", ")).toContain(selector);
  });

  it("does not count a scrolling area made focusable for the keyboard", () => {
    expect(CONTROL_SELECTOR).not.toContain("tabindex");
  });
});

const key: KeyPress = {
  key: "k",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  isComposing: false,
  defaultPrevented: false,
  inField: false,
  inDialog: false,
};

describe("keyAction", () => {
  it("Esc goes back to typing in every voice state", () => {
    expect(keyAction({ ...key, key: "Escape" }, true)).toBe("beside");
    expect(keyAction({ ...key, key: "Escape" }, false)).toBe("beside");
  });

  it.each(["k", "7", "?", "क", "क्", "é", "😀"])("%s types a character while the genie is small", (typed) => {
    expect(keyAction({ ...key, key: typed }, true)).toBe("type");
    expect(keyAction({ ...key, key: typed }, false)).toBeNull();
  });

  it.each(["Enter", "Tab", "Shift", "ArrowDown", "Backspace", "Dead", "F5", " "])("%s does not", (name) => {
    expect(keyAction({ ...key, key: name }, true)).toBeNull();
  });

  it.each<Partial<KeyPress>>([
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { isComposing: true },
    { defaultPrevented: true },
    { inField: true },
    { inDialog: true },
  ])("nothing happens with %o", (change) => {
    expect(keyAction({ ...key, ...change }, true)).toBeNull();
  });

  it("a dialog keeps its own Esc", () => {
    expect(keyAction({ ...key, key: "Escape", inDialog: true }, true)).toBeNull();
  });
});
