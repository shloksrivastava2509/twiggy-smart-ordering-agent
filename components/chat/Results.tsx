"use client";

import { useRef } from "react";
import type { AddToCartInput, Cart, Order } from "@/lib/client/api";
import { BillCard } from "./BillCard";
import type { SendText } from "./chat-types";
import { Picks } from "./Picks";
import type { Bill } from "./read/bill";
import type { Picks as PicksData } from "./read/picks";
import { Tracker } from "./Tracker";
import { newestHeading, useFocusAfterLoss } from "./useFocusAfterLoss";
import styles from "./Results.module.css";

/** Everything a reply's results need from the screen. One object, shared by the chat and the board. */
export type ResultsShared = {
  bill: Bill | null;
  order: Order | null;
  cart: Cart | null;
  /** Nothing can be sent: Genie is answering, or a message waits for the connection. */
  busy: boolean;
  placing: boolean;
  send: SendText;
  onYes: SendText;
  changeCart: (input: AddToCartInput) => Promise<void>;
  refreshOrder: () => void;
  /** Cancels the order on the server (POST /api/orders/{id}/cancel). */
  cancelOrder: (orderId: string) => Promise<unknown>;
  /** The composer shows the mic. */
  voice: boolean;
};

type Props = {
  shared: ResultsShared;
  place: "board" | "inline";
  picks: PicksData | null;
  showBill: boolean;
  showOrder: boolean;
  /** The reply's time, for the board's eyebrow. */
  time: string | null;
};

/**
 * A reply's picks, bill and tracker. The same component renders under the reply on
 * phones (`inline`) and on the board on laptops; CSS shows one or the other.
 */
export function Results({ shared, place, picks, showBill, showOrder, time }: Props) {
  const { bill, order } = shared;
  // Each card looks after its own buttons; this is for a whole card that goes away, for
  // example the bill when the tracker takes its place on the board.
  const root = useRef<HTMLDivElement>(null);
  const focusCare = useFocusAfterLoss(() => newestHeading(root.current ?? document));
  const bills = showBill && bill;
  const orders = showOrder && order;
  if (!picks && !bills && !orders) return null;
  return (
    <div ref={root} className={place === "inline" ? styles.inline : styles.board} {...focusCare}>
      {picks && <Picks picks={picks} place={place} time={time} cart={shared.cart} changeCart={shared.changeCart} />}
      {bills && (
        <BillCard
          bill={bill}
          place={place}
          busy={shared.busy}
          placing={shared.placing}
          onYes={shared.onYes}
          send={shared.send}
          voice={shared.voice}
        />
      )}
      {orders && <Tracker order={order} place={place} onCancel={shared.cancelOrder} onChanged={shared.refreshOrder} />}
    </div>
  );
}
