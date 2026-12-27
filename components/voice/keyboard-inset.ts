"use client";

// Keeps a bottom-sticky dock above an iPhone's software keyboard. Safari shrinks only the
// visual viewport when the keyboard opens, so an element stuck to the bottom of the page
// ends up under the keyboard. The hidden height is written to --keyboard-inset on <html>,
// and the dock uses it as its bottom offset.

import { useEffect } from "react";

type ViewportFacts = {
  /** window.innerHeight. */
  layoutHeight: number;
  /** visualViewport height, offsetTop and scale. */
  visibleHeight: number;
  visibleTop: number;
  scale: number;
  /** Focus is in something that opens the keyboard. */
  typing: boolean;
};

/**
 * Pixels at the bottom of the page hidden under the keyboard. Zero unless the user is
 * typing, because Safari 26 can keep reporting a gap after the keyboard has closed, and
 * zero when the page is pinch-zoomed, because the visible part is then smaller anyway.
 * (visibleTop is below 0 while Safari bounces past the top of the page.)
 */
export function keyboardInset({ layoutHeight, visibleHeight, visibleTop, scale, typing }: ViewportFacts): number {
  if (!typing || scale > 1.01) return 0;
  return Math.max(0, Math.round(layoutHeight - visibleHeight - Math.max(0, visibleTop)));
}

const OPENS_KEYBOARD = "textarea, select, [contenteditable='true'], input:not([type='checkbox'], [type='radio'], [type='button'], [type='submit'])";

/** Writes --keyboard-inset on <html> while mounted. */
export function useKeyboardInset(): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () => {
      const inset = keyboardInset({
        layoutHeight: window.innerHeight,
        visibleHeight: viewport.height,
        visibleTop: viewport.offsetTop,
        scale: viewport.scale,
        typing: document.activeElement?.matches(OPENS_KEYBOARD) ?? false,
      });
      root.style.setProperty("--keyboard-inset", `${inset}px`);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
      root.style.removeProperty("--keyboard-inset");
    };
  }, []);
}
