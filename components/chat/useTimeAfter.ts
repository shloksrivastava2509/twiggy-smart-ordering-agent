import { useEffect, useState } from "react";

/**
 * The time in ms, looked at again just after `deadline` (an ISO time) passes; 0 before
 * that. The bill uses it to turn "expired" at the right moment without a ticking clock.
 */
export function useTimeAfter(deadline: string | null): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const wait = Math.max(0, Date.parse(deadline) - Date.now()) + 250;
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [deadline]);
  return now;
}
