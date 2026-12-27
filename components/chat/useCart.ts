// The tray, kept in step with the server. The cards and steppers change it through
// /api/cart; Genie changes it through its tools, so the screen reloads it after each
// of Genie's turns. Every request gets a number, and only the newest request's answer
// is shown, so a slow, older answer never overwrites a newer one.

import { useCallback, useEffect, useState } from "react";
import { addToCart, getCart, type AddToCartInput, type Cart } from "@/lib/client/api";
import { ApiError } from "@/lib/client/fetch";
import { Latest } from "./latest";

export type CartControl = {
  cart: Cart | null;
  /** True if the tray shown is up to date: no request is out and the newest one worked. */
  current: boolean;
  reload: () => void;
  /** Changes the tray. Resolves when done; rejects with the ApiError if the server refused. */
  change: (input: AddToCartInput) => Promise<void>;
};

export function useCart(onLoggedOut: () => void): CartControl {
  const [cart, setCart] = useState<Cart | null>(null);
  const [inFlight, setInFlight] = useState(0);
  const [failed, setFailed] = useState(false); // the newest request, so the tray may be old
  const [latest] = useState(() => new Latest());

  const run = useCallback(
    async (request: () => Promise<Cart>): Promise<boolean> => {
      const isNewest = latest.start();
      setInFlight((n) => n + 1);
      try {
        const next = await request();
        if (isNewest()) {
          setCart(next);
          setFailed(false);
        }
        return isNewest();
      } catch (err) {
        if (isNewest()) setFailed(true);
        if (err instanceof ApiError && err.code === "UNAUTHORIZED") onLoggedOut();
        throw err;
      } finally {
        setInFlight((n) => n - 1);
      }
    },
    [latest, onLoggedOut],
  );

  const reload = useCallback(() => {
    // A failed reload keeps the tray as it was; the next turn or change loads it again.
    run(getCart).catch(() => {});
  }, [run]);

  const change = useCallback(
    async (input: AddToCartInput) => {
      let shown = false;
      try {
        shown = await run(() => addToCart(input));
      } finally {
        // Load the tray once more if a newer request started meanwhile (it may have been
        // answered before this change was saved), or if this one failed: a change can be
        // saved even when its answer is lost.
        if (!shown) reload();
      }
    },
    [run, reload],
  );

  // The first load. Written out rather than calling reload(), because an effect should
  // not set state before its work has started (reload counts the request at once).
  useEffect(() => {
    const isNewest = latest.start();
    getCart().then(
      (next) => {
        if (isNewest()) setCart(next);
      },
      () => {}, // the next turn or change loads it again
    );
  }, [latest]);

  return { cart, current: inFlight === 0 && !failed, reload, change };
}
