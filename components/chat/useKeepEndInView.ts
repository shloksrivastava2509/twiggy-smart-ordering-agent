// The dock changes size: the genie grows out of the mic, words arrive in the caption, a
// message gets a second line. If the end of the chat was in view, keep it there, or its
// last lines would be hidden behind the taller dock.

import { useEffect, useRef, type RefObject } from "react";
import { pageScrolls } from "./useFollowReply";

/** The end counts as in view when it is less than this far below the dock's edge. */
const NEAR_PX = 80;

/** `dock` must come straight after the conversation. `holding`: a spoken yes is waiting to be sent. */
export function useKeepEndInView(dock: RefObject<HTMLElement | null>, holding: boolean): void {
  const height = useRef(0);
  useEffect(() => {
    const box = dock.current;
    if (!box) return;
    // Also called once at the start, and again when `holding` changes.
    const observer = new ResizeObserver(() => {
      const grown = height.current === 0 ? 0 : box.offsetHeight - height.current;
      height.current = box.offsetHeight;
      if (holding && pageScrolls()) return; // HoldStrip brings the bill's total into view instead
      const scroller = pageScrolls() ? document.documentElement : box.previousElementSibling;
      if (grown <= 0 || !scroller) return;
      const below = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
      if (below < NEAR_PX + grown) scroller.scrollTo({ top: scroller.scrollHeight, behavior: "instant" });
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [dock, holding]);
}
