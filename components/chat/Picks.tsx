import { DietMark } from "@/components/ui/DietMark";
import type { AddToCartInput, Cart } from "@/lib/client/api";
import { DishTile } from "./DishTile";
import { inCart } from "./read/cart";
import type { Picks as PicksData } from "./read/picks";
import styles from "./Results.module.css";
import tileStyles from "./DishTile.module.css";

type Props = {
  picks: PicksData;
  place: "board" | "inline";
  /** "12:40 pm", for the board's eyebrow. */
  time: string | null;
  cart: Cart | null;
  changeCart: (input: AddToCartInput) => Promise<void>;
};

/** Genie's picks: the headline (board) or a hidden heading (phone), the chips, then the cards. */
export function Picks({ picks, place, time, cart, changeCart }: Props) {
  return (
    <section className={styles.picks}>
      {place === "board" ? (
        <div className={styles.head}>
          <p className="eyebrow">Genie’s picks{time && ` · ${time}`}</p>
          <h2 className={`${styles.title} cond`} tabIndex={-1} data-results-heading>
            {picks.title}
          </h2>
          {picks.sub && <p className={styles.sub}>{picks.sub}</p>}
        </div>
      ) : (
        <h3 className="sr-only" tabIndex={-1} data-results-heading>
          {picks.title}
        </h3>
      )}
      {picks.chips.length > 0 && (
        <ul className={`${styles.applied} ${place === "inline" ? styles.appliedInline : ""}`} aria-label="Keeping to">
          {picks.chips.map((chip) => (
            <li key={chip.label}>
              {chip.diet ? <DietMark kind={chip.diet} label={chip.label} /> : chip.label}
            </li>
          ))}
        </ul>
      )}
      <ul className={tileStyles.tiles}>
        {picks.dishes.map((dish, i) => (
          <li key={dish.dishId}>
            <DishTile
              dish={dish}
              number={i + 1}
              avoided={picks.avoided}
              inTray={inCart(cart, dish.dishId)}
              trayRestaurant={cart?.restaurant?.name ?? null}
              inline={place === "inline"}
              onAdd={(replace) =>
                changeCart({ dish_id: dish.dishId, quantity: 1, mode: "add", replace_cart: replace, avoid_allergens: picks.avoided, diet: picks.diet })
              }
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
