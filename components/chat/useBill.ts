import { useEffect } from "react";
import type { Cart } from "@/lib/client/api";
import type { ChatMessage } from "./chat-types";
import { cartMatches, currentBill, previewDeadline, type Bill } from "./read/bill";
import { useTimeAfter } from "./useTimeAfter";

type Input = {
  messages: ChatMessage[];
  /** Genie is answering. */
  busy: boolean;
  cart: Cart | null;
  /** The tray is up to date (useCart). Only then is the bill compared with it. */
  cartCurrent: boolean;
  /** What came before each tray change (read/bill.ts, noteTrayChange). */
  trayChanges: readonly string[];
  /** The tray was changed since the newest bill: keeps that bill out of date for good. */
  onTrayChanged: () => void;
};

/** The bill on screen, or null: the card shows it, and a spoken yes is judged against it. */
export function useBill({ messages, busy, cart, cartCurrent, trayChanges, onTrayChanged }: Input): Bill | null {
  const now = useTimeAfter(previewDeadline(messages));
  const cartLines = busy || !cartCurrent || !cart ? null : cart.items;
  const bill = currentBill(messages, cartLines, now, trayChanges);

  // The tray differs from the bill, though not by a change made here: another tab or app
  // did it. Remembered, or the Yes would come back whenever the tray is not compared.
  const changedElsewhere =
    cartLines !== null && bill?.state === "out-of-date" && !bill.trayChanged && !cartMatches(bill.items, cartLines);
  useEffect(() => {
    if (changedElsewhere) onTrayChanged();
  }, [changedElsewhere, onTrayChanged]);

  return bill;
}
