"use client";

import { useState } from "react";
import { DietMark } from "@/components/ui/DietMark";
import type { DietKind } from "@/components/ui/labels";
import type { AddToCartInput, Cart } from "@/lib/client/api";
import { ApiError } from "@/lib/client/fetch";
import { MinusIcon, PlusIcon, TrashIcon } from "./icons";
import { MAX_QUANTITY, QUANTITY_LIMIT_TEXT } from "./read/cart";
import { rupees } from "./read/format";
import styles from "./Tray.module.css";

type Props = {
  cart: Cart;
  changeCart: (input: AddToCartInput) => Promise<void>;
  /** A dish's last portion was removed: its row, and the focused button, are gone. */
  onRemoved: (dishId: string) => void;
};

const DIET_KINDS: readonly string[] = ["veg", "nonveg", "egg"];

/**
 * The tray's dishes, each with − and + (specs/chat.md 4.3). A change sets the new
 * quantity on the server (mode "set"; 0 removes). While it saves, that dish's stepper
 * is disabled and its quantity shows "…". The buttons use aria-disabled, not disabled,
 * so a keyboard user's focus stays on the button they pressed.
 */
export function TrayItems({ cart, changeCart, onRemoved }: Props) {
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function setQuantity(dishId: string, quantity: number) {
    if (saving) return;
    if (quantity > MAX_QUANTITY) return setMessage(QUANTITY_LIMIT_TEXT);
    setSaving(dishId);
    setMessage(null);
    try {
      await changeCart({ dish_id: dishId, quantity, mode: "set" });
      if (quantity === 0) onRemoved(dishId);
    } catch (err) {
      if (err instanceof ApiError && err.code === "QUANTITY_LIMIT") setMessage(QUANTITY_LIMIT_TEXT);
      else setMessage(err instanceof Error ? err.message : "Could not change the tray. Please try again.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className={styles.itemsArea}>
      <ul className={styles.items}>
        {cart.items.map((item) => {
          const busy = saving === item.dish_id;
          const last = item.quantity === 1;
          return (
            <li key={item.dish_id} className={styles.item}>
              <span className={styles.itemName}>
                {DIET_KINDS.includes(item.veg_type) ? <DietMark kind={item.veg_type as DietKind} label="" /> : null}
                {item.name}
              </span>
              <span className={styles.stepper}>
                <button
                  type="button"
                  className={styles.step}
                  aria-disabled={busy || undefined}
                  aria-label={last ? `Remove ${item.name}` : `Remove one ${item.name}`}
                  onClick={() => setQuantity(item.dish_id, item.quantity - 1)}
                >
                  {last ? <TrashIcon /> : <MinusIcon />}
                </button>
                <output className={styles.quantity} aria-live="polite">
                  {busy ? "…" : item.quantity}
                </output>
                <button
                  type="button"
                  className={styles.step}
                  aria-disabled={busy || undefined}
                  aria-label={`Add one ${item.name}`}
                  onClick={() => setQuantity(item.dish_id, item.quantity + 1)}
                >
                  <PlusIcon />
                </button>
              </span>
              <span className={styles.linePrice}>{rupees(item.line_total)}</span>
            </li>
          );
        })}
      </ul>
      <p className={styles.message} role="status">
        {message}
      </p>
    </div>
  );
}
