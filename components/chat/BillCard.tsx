"use client";

import { useRef } from "react";
import { Button } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/Notice";
import { BILL_TOTAL } from "@/components/voice/HoldStrip";
import type { SendText } from "./chat-types";
import { canSayYes, limitNotice, yesMessage, type Bill } from "./read/bill";
import { clockTime, paymentWord, rupees } from "./read/format";
import { useFocusAfterLoss } from "./useFocusAfterLoss";
import styles from "./BillCard.module.css";

type Props = {
  bill: Bill;
  place: "board" | "inline";
  /** Nothing can be sent: Genie is answering, or a message waits for the connection. */
  busy: boolean;
  /** The Yes was pressed or said, and Genie is answering it. */
  placing: boolean;
  onYes: SendText;
  send: SendText;
  /** The composer shows the mic, so the hint may mention talking. */
  voice: boolean;
};

/** Ask Genie for a fresh bill (specs/chat.md 4.2). */
const NEW_BILL = "Show me the bill";

/**
 * The order preview: the bill on the left, the huge total and the checks on the right.
 * The Yes sends a chat message, so the server's guards decide; it never places the
 * order by itself.
 */
export function BillCard({ bill, place, busy, placing, onYes, send, voice }: Props) {
  const stale = bill.state === "out-of-date" || bill.state === "expired" || bill.state === "new-bill-refused";
  const over = limitNotice(bill);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusCare = useFocusAfterLoss(() => heading.current);
  return (
    <section
      className={`${styles.bill} ${place === "inline" ? styles.inline : ""} ${stale ? styles.stale : ""}`}
      aria-label={`Order preview, ${bill.restaurantName}`}
      {...focusCare}
    >
      <div className={styles.left}>
        <p className="eyebrow">Order preview · expires {clockTime(bill.expiresAt)}</p>
        <div>
          <h3 ref={heading} className={`${styles.restaurant} cond`} tabIndex={-1} data-results-heading>
            {bill.restaurantName}
          </h3>
          <p className={styles.sub}>
            {bill.cuisine ? `${bill.cuisine} · arrives` : "Arrives"} in about {bill.etaMinutes} min
          </p>
        </div>
        <table className={styles.rows}>
          <caption className="sr-only">Bill</caption>
          <tbody>
            {bill.items.map((item) => (
              <tr key={item.dishId} className={styles.item}>
                <th scope="row">
                  {item.name} <span className={styles.quantity}>× {item.quantity}</span>
                  {(item.facts || item.quantity > 1) && (
                    <span className={styles.fine}>
                      {item.quantity > 1 && `${rupees(item.unitPrice)} each`}
                      {item.quantity > 1 && item.facts && " · "}
                      {item.facts}
                    </span>
                  )}
                </th>
                <td>{rupees(item.lineTotal)}</td>
              </tr>
            ))}
            <tr className={styles.subtotal}>
              <th scope="row">Subtotal</th>
              <td>{rupees(bill.subtotal)}</td>
            </tr>
            <tr>
              <th scope="row">GST 5%</th>
              <td>{rupees(bill.gst)}</td>
            </tr>
            <tr>
              <th scope="row">Delivery</th>
              <td>{rupees(bill.deliveryFee)}</td>
            </tr>
          </tbody>
        </table>
        <dl className={styles.meta}>
          <dt>Payment</dt>
          <dd>{paymentWord(bill.paymentMethod)}</dd>
          <dt>Deliver to</dt>
          <dd>{bill.deliveryAddress}</dd>
        </dl>
        <p className={styles.small}>Allergens as listed by the restaurant. If an allergy is severe, tell the restaurant when they call.</p>
      </div>

      <div className={styles.right}>
        <p className="eyebrow">Total</p>
        {/* Marked on phones only: a spoken yes keeps this total in view above the dock. */}
        <p className={`${styles.total} cond`} {...(place === "inline" ? BILL_TOTAL : {})}>
          {rupees(bill.total)}
        </p>
        {over && bill.state !== "placed" && <Notice kind="box">{over}</Notice>}
        {bill.checks.length > 0 && (
          <ul className={styles.checks} aria-label="Checked against your request">
            {bill.checks.map((check) => (
              <li key={check.bold}>
                <CheckIcon className={styles.checkIcon} />
                <span>
                  <b>{check.bold}</b>
                  {check.rest}
                </span>
              </li>
            ))}
          </ul>
        )}
        <BillActions bill={bill} busy={busy} placing={placing} onYes={onYes} send={send} voice={voice} />
      </div>
    </section>
  );
}

function BillActions({ bill, busy, placing, onYes, send, voice }: Omit<Props, "place">) {
  if (bill.state === "placed") {
    return (
      <p className={styles.ordered}>
        <CheckIcon />
        Ordered · {bill.orderId}
      </p>
    );
  }

  if (!canSayYes(bill)) {
    // A refused newer bill: asking again gives the same answer until the tray or the limit changes.
    const again = bill.state !== "new-bill-refused";
    const ruled = bill.state === "refused" || bill.state === "new-bill-refused";
    return (
      <div className={styles.actions}>
        <Notice kind={ruled ? "box" : "problem"}>{bill.notice}</Notice>
        {again && (
          <Button variant="secondary" disabled={busy} onClick={() => send(NEW_BILL)}>
            Get a new bill
          </Button>
        )}
      </div>
    );
  }

  const secondAsk = bill.state === "second-ask";
  const how = voice ? "say" : "type";
  // Once Genie has said something else, only a yes with the amount counts (read/bill.ts).
  const bareYes = bill.justAsked || busy;
  return (
    <div className={styles.actions}>
      <Button size="lg" disabled={busy && !placing} busy={placing} busyLabel="Placing order…" onClick={() => onYes(yesMessage(bill))}>
        {secondAsk ? `Yes, ${rupees(bill.total)}` : "Yes, place order"}
      </Button>
      <Button variant="secondary" disabled={busy} onClick={() => send("No, change something")}>
        No, change something
      </Button>
      <p className={styles.hint}>
        {secondAsk ? (
          <>
            Or {how} <q>yes, {bill.total}</q>.
          </>
        ) : (
          <>
            You can also {voice ? "type or say" : "type"} {bareYes ? <q lang="hi-Latn">haan</q> : <q>yes, {bill.total}</q>}.
          </>
        )}
      </p>
    </div>
  );
}
