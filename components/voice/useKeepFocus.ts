"use client";

import { useLayoutEffect, type RefObject } from "react";

/**
 * For a part that goes away with a button inside it (the yes hold, Try again): if the
 * button has the keyboard focus at that moment, focus moves to the genie instead of
 * being lost. The cleanup runs just before React takes the part out of the page.
 */
export function useKeepFocus(part: RefObject<HTMLElement | null>, genieRef: RefObject<HTMLButtonElement | null>): void {
  useLayoutEffect(() => {
    const box = part.current;
    const genie = genieRef.current;
    return () => {
      if (box?.contains(document.activeElement)) genie?.focus({ preventScroll: true });
    };
  }, [part, genieRef]);
}
