import { useEffect, useState } from "react";

/** True once `after` ms have passed while `active` stays true; false again when it ends. */
export function useDelay(active: boolean, after: number): boolean {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setPassed(true), after);
    return () => {
      clearTimeout(timer);
      setPassed(false);
    };
  }, [active, after]);
  return active && passed;
}
