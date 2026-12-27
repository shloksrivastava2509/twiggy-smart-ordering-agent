// While Genie writes a reply, move its start to its place: 16px under the header (the
// reply's scroll-margin-top). A short reply cannot get there yet, because there is nothing
// below it to scroll, so it is moved again each time it grows. This ends when the reply is
// in place, when it is finished, or at once when the user scrolls.

import { useEffect, type RefObject } from "react";

/** True when the page itself scrolls (phones); on laptops the log scrolls inside its column. */
export function pageScrolls(): boolean {
  return matchMedia("(max-width: 900px)").matches;
}

/** Two lines of a reply and the gap between paragraphs. */
const TWO_LINES_PX = 64;

/** Keys that scroll, unless they are typed in a text field. Tab also scrolls: to what it focuses. */
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

function scrolls(event: KeyboardEvent): boolean {
  if (event.key === "Tab") return true;
  const typing = event.target instanceof Element && event.target.closest("input, textarea") !== null;
  return SCROLL_KEYS.has(event.key) && !typing;
}

/** How many pixels the reply's start is below its place. */
function distanceToPlace(reply: HTMLElement, log: HTMLElement): number {
  const top = pageScrolls() ? 0 : log.getBoundingClientRect().top;
  return reply.getBoundingClientRect().top - top - parseFloat(getComputedStyle(reply).scrollMarginTop);
}

export function useFollowReply(ref: RefObject<HTMLElement | null>, working: boolean) {
  useEffect(() => {
    const reply = ref.current;
    const log = reply?.parentElement;
    if (!working || !reply || !log) return;
    const scroller = pageScrolls() ? document.documentElement : log;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const done = new AbortController(); // removes the listeners below

    function follow() {
      if (done.signal.aborted || !reply?.isConnected || !log) return;
      const distance = distanceToPlace(reply, log);
      if (Math.abs(distance) < 1) return stop();
      // New words move the chat at once: browsers ignore the wheel during a smooth move, and
      // words come so often that one would always be under way. Only a card or a step glides.
      const room = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
      const small = Math.min(distance, room) <= TWO_LINES_PX;
      scroller.scrollBy({ top: distance, behavior: small || calm ? "instant" : "smooth" });
    }

    function stop() {
      observer.disconnect();
      done.abort();
    }

    // Calls follow once at the start, then each time the reply grows.
    const observer = new ResizeObserver(follow);
    observer.observe(reply);

    function letUserScroll() {
      scroller.scrollBy({ top: 0, behavior: "instant" }); // ends a smooth move still under way
      stop();
    }

    // The user scrolls: by wheel, finger or keys, or by pressing on the chat (its scrollbar too).
    const { signal } = done;
    scroller.addEventListener("wheel", letUserScroll, { passive: true, signal });
    scroller.addEventListener("touchmove", letUserScroll, { passive: true, signal });
    log.addEventListener("pointerdown", letUserScroll, { signal });
    window.addEventListener("keydown", (event) => scrolls(event) && letUserScroll(), { signal });

    return () => {
      follow(); // the last words may have arrived just now
      stop();
    };
  }, [ref, working]);
}
