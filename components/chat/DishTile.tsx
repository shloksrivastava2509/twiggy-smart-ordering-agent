"use client";

import { useState } from "react";
import { AllergenWords } from "@/components/ui/AllergenWords";
import { Button } from "@/components/ui/Button";
import { DietMark } from "@/components/ui/DietMark";
import { CheckIcon } from "@/components/ui/icons";
import type { DietKind } from "@/components/ui/labels";
import { ApiError } from "@/lib/client/fetch";
import type { AllergenTag } from "@/lib/domain/allergens";
import { ClockIcon } from "./icons";
import { rupees, splitVariant } from "./read/format";
import type { PickDish } from "./read/picks";
import styles from "./DishTile.module.css";

type Props = {
  dish: PickDish;
  /** 1, 2 or 3, shown as "01". */
  number: number;
  /** The allergens the search kept out, ticked as "No peanut". */
  avoided: string[];
  inTray: boolean;
  /** The restaurant the tray holds now, for the one-restaurant message. */
  trayRestaurant: string | null;
  /** Adds one to the tray. `replace`: empty the tray first. Rejects with the server's refusal. */
  onAdd: (replace: boolean) => Promise<void>;
  /** Inline on a phone: the name is 36px instead of 40px. */
  inline: boolean;
};

const DIET_KINDS: readonly string[] = ["veg", "nonveg", "egg"];

/** One of Genie's picks (specs/dish-tile.md): the name first, the all-in price second. */
export function DishTile({ dish, number, avoided, inTray, trayRestaurant, onAdd, inline }: Props) {
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [otherRestaurant, setOtherRestaurant] = useState(false);
  const { name, variant } = splitVariant(dish.name);

  async function add(replace: boolean) {
    if (adding || inTray) return;
    setAdding(true);
    setMessage(null);
    setOtherRestaurant(false);
    try {
      await onAdd(replace);
    } catch (err) {
      if (err instanceof ApiError && err.code === "CART_HAS_OTHER_RESTAURANT") {
        setOtherRestaurant(true);
        setMessage(`Your tray has dishes from ${trayRestaurant ?? "another restaurant"}. One restaurant per order.`);
      } else {
        setMessage(err instanceof Error ? err.message : "Could not add it. Please try again.");
      }
    } finally {
      setAdding(false);
    }
  }

  return (
    <article className={`${styles.tile} ${inline ? styles.inline : ""}`}>
      <div className={styles.top}>
        <p className={styles.eyebrow}>
          <span className={styles.number}>{String(number).padStart(2, "0")}</span>
          <span>{dish.cuisine}</span>
        </p>
        <p className={styles.price}>
          <b>{rupees(dish.allIn)}</b>
          <small>ALL-IN</small>
        </p>
      </div>
      <h3 className={`${styles.name} cond`}>
        {name}
        {variant && (
          <small>
            <span className="sr-only">, </span>
            {variant}
          </small>
        )}
      </h3>
      <div className={styles.body}>
        <p className={styles.restaurant}>
          <span>{dish.restaurantName} ·</span>
          <span className={styles.eta}>
            {dish.restaurantRating.toFixed(1)} rating ·
            <ClockIcon className={styles.clock} />
            {dish.etaMinutes} min
          </span>
        </p>
        <ul className={styles.facts}>
          <li>{DIET_KINDS.includes(dish.vegType) ? <DietMark kind={dish.vegType as DietKind} /> : dish.vegType}</li>
          <li>
            <span className={styles.heat} aria-hidden="true">
              {[1, 2, 3, 4, 5].map((level) => (
                <i key={level} className={level <= dish.spice ? styles.on : undefined} />
              ))}
            </span>
            Spice {dish.spice}/5
          </li>
        </ul>
        <div className={styles.allergens}>
          <AllergenWords allergens={dish.allergens} avoided={avoided as AllergenTag[]} />
        </div>
        <p className={styles.message} role="status">
          {message}
        </p>
        {otherRestaurant && (
          <Button variant="secondary" size="sm" onClick={() => add(true)} busy={adding} busyLabel="Adding…">
            Empty tray and add
          </Button>
        )}
        {inTray ? (
          <Button variant="secondary" size="sm" className={styles.inTray} aria-label={`${dish.name} is in your tray`}>
            <CheckIcon />
            In tray
          </Button>
        ) : (
          <Button
            size="sm"
            className={styles.add}
            aria-label={`Add ${dish.name} from ${dish.restaurantName}`}
            busy={adding && !otherRestaurant}
            busyLabel="Adding…"
            onClick={() => add(false)}
          >
            Add to tray
          </Button>
        )}
      </div>
    </article>
  );
}
