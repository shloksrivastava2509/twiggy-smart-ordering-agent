import type { AllergenTag } from "@/lib/domain/allergens";
import { CheckIcon } from "./icons";
import { allergenLine } from "./labels";
import styles from "./AllergenWords.module.css";

type Props = {
  /** The allergen tags the dish lists. */
  allergens: readonly string[];
  /** The user's allergen tags (Profile.allergens). Words we cannot check are never ticked. */
  avoided?: readonly AllergenTag[];
};

/** "Contains gluten, dairy", then a tick for each of the user's allergens the dish does not list. */
export function AllergenWords({ allergens, avoided = [] }: Props) {
  const { contains, absent } = allergenLine(allergens, avoided);
  return (
    <p className={styles.line}>
      {contains.length > 0 ? (
        <span>
          Contains <b className={styles.strong}>{contains.join(", ")}</b>
        </span>
      ) : (
        <span>No listed allergens</span>
      )}
      {absent.map((word) => (
        <span key={word} className={styles.absent}>
          <CheckIcon className={styles.icon} />
          No {word}
        </span>
      ))}
    </p>
  );
}
