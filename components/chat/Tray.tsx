"use client";

import { useEffect, useRef, type RefObject } from "react";
import { Button } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";
import { useKeepFocus } from "@/components/voice/useKeepFocus";
import type { AddToCartInput, Cart } from "@/lib/client/api";
import { count, rupees } from "./read/format";
import { itemCount, TRAY_STATE_TEXT, type trayState } from "./read/cart";
import { TrayItems } from "./TrayItems";
import styles from "./Tray.module.css";

type TrayState = ReturnType<typeof trayState>;

type Common = { cart: Cart; state: TrayState };

/** The tray's headings, so focus can go back to the tray after a dish is removed. */
export const TRAY_BAR_TITLE = "tray-bar-title";
export const TRAY_SHEET_TITLE = "tray-sheet-title";

type Changes = {
  changeCart: (input: AddToCartInput) => Promise<void>;
  /** A dish's last portion was removed; `heading` is this tray's heading id. */
  onRemoved: (dishId: string, heading: string) => void;
};

/** "₹228 + ₹11 GST + ₹30 delivery". */
function splitLine(cart: Cart): string {
  const b = cart.breakdown;
  return b ? `${rupees(b.subtotal)} + ${rupees(b.gst)} GST + ${rupees(b.delivery_fee)} delivery` : "";
}

function StateLine({ state }: { state: TrayState }) {
  if (state === "waiting") {
    return (
      <span className={styles.waiting}>
        <span className={styles.blip} aria-hidden="true" />
        {TRAY_STATE_TEXT.waiting}
      </span>
    );
  }
  if (state === "ordered") {
    return (
      <span className={styles.waiting}>
        <CheckIcon />
        {TRAY_STATE_TEXT.ordered}
      </span>
    );
  }
  return <span className={styles.state}>{TRAY_STATE_TEXT["not-ordered"]}</span>;
}

/**
 * The tray on the board (laptops): title, the dishes with steppers, and the total.
 * Between 901 and 1240px the dishes are hidden, so the "{restaurant} · n items" line
 * is a button that opens the tray panel, where the steppers are.
 */
export function TrayBar({ cart, state, changeCart, onRemoved, onOpen }: Common & Changes & { onOpen: () => void }) {
  return (
    <aside className={styles.bar} aria-label="Tray">
      <div className={styles.barHead}>
        <h2 id={TRAY_BAR_TITLE} className={`${styles.barTitle} cond`} tabIndex={-1}>
          Tray
        </h2>
        <button type="button" className={styles.barOpen} onClick={onOpen}>
          {cart.restaurant?.name} · {count(itemCount(cart), "item")}
        </button>
      </div>
      <div className={styles.barItems}>
        <TrayItems cart={cart} changeCart={changeCart} onRemoved={(dishId) => onRemoved(dishId, TRAY_BAR_TITLE)} />
      </div>
      <div className={styles.sum}>
        <span className={`${styles.barTotal} cond`}>{rupees(cart.breakdown?.total ?? 0)}</span>
        <small>{splitLine(cart)}</small>
        <StateLine state={state} />
      </div>
    </aside>
  );
}

type FoldProps = Common & { onOpen: () => void; genieRef: RefObject<HTMLButtonElement | null> };

/**
 * The 52px tray bar in the dock on phones. Opens the tray panel. It makes way for the large
 * genie: if it has the focus then, for example after "Get the bill", the genie takes it.
 */
export function TrayFold({ cart, state, onOpen, genieRef }: FoldProps) {
  const bar = useRef<HTMLButtonElement>(null);
  useKeepFocus(bar, genieRef);
  const n = count(itemCount(cart), "item");
  const total = rupees(cart.breakdown?.total ?? 0);
  return (
    <button
      ref={bar}
      type="button"
      className={styles.fold}
      onClick={onOpen}
      aria-label={`Tray: ${n} from ${cart.restaurant?.name}, total ${total}, ${TRAY_STATE_TEXT[state].toLowerCase()}`}
    >
      <span className={`${styles.foldTitle} cond`}>Tray</span>
      <span className={styles.foldMiddle}>
        <b>
          {n} · {cart.restaurant?.name}
        </b>
        {TRAY_STATE_TEXT[state]}
      </span>
      <span className={`${styles.foldTotal} cond`}>{total}</span>
    </button>
  );
}

type SheetProps = Common &
  Changes & {
    open: boolean;
    busy: boolean;
    onClose: () => void;
    onGetBill: () => void;
  };

/**
 * The tray panel: a modal dialog sliding up from the bottom. The browser keeps focus
 * inside it, closes it on Esc and gives focus back to the button that opened it.
 */
export function TraySheet({ cart, state, open, busy, onClose, changeCart, onRemoved, onGetBill }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={styles.sheet}
      aria-labelledby={TRAY_SHEET_TITLE}
      onClose={onClose}
      // A click on the dialog itself, outside its content, is a click on the backdrop.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.sheetInner}>
        <h2 id={TRAY_SHEET_TITLE} className="eyebrow" tabIndex={-1}>
          Tray · {cart.restaurant?.name}
        </h2>
        <TrayItems cart={cart} changeCart={changeCart} onRemoved={(dishId) => onRemoved(dishId, TRAY_SHEET_TITLE)} />
        <p className={styles.split}>{splitLine(cart)}</p>
        <p className={`${styles.sheetTotal} cond`}>{rupees(cart.breakdown?.total ?? 0)}</p>
        <StateLine state={state} />
        <div className={styles.sheetButtons}>
          <Button
            disabled={busy}
            onClick={() => {
              onGetBill();
              onClose();
            }}
          >
            Get the bill
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </dialog>
  );
}
