// When the focused control goes away (the Yes is replaced, a card makes way for another)
// or is disabled, the browser drops keyboard focus on the page. This gives it to the
// heading of the card instead (specs/chat.md 7).

import { useLayoutEffect, useRef, type FocusEvent } from "react";

/** The heading of the newest results the user can see in `root` (headings carry data-results-heading). */
export function newestHeading(root: ParentNode): HTMLElement | null {
  const headings = [...root.querySelectorAll<HTMLElement>("[data-results-heading]")];
  return headings.findLast((heading) => heading.checkVisibility()) ?? null;
}

/** Spread the result on the element whose controls to look after. */
export function useFocusAfterLoss(findHeading: () => HTMLElement | null) {
  const focused = useRef<HTMLElement | null>(null);

  // After every render: is the focused control gone or disabled, and is focus now nowhere?
  // A layout effect, because the browser's blur for a disabled control comes just after.
  useLayoutEffect(() => {
    const control = focused.current;
    if (!control || (control.isConnected && !control.matches(":disabled"))) return;
    focused.current = null;
    const active = document.activeElement;
    const nowhere = active === null || active === document.body || active === control;
    // No scrolling: the chat may be moving to Genie's reply at the same time.
    if (nowhere) findHeading()?.focus({ preventScroll: true });
  });

  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      focused.current = event.target;
    },
    // The user moved on by themselves. (React sends no blur when it removes the control.)
    onBlur: () => {
      focused.current = null;
    },
  };
}
