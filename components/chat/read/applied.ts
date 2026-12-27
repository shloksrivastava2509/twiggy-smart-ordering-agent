// The "keeping to" chips: what Genie applied to a search ("Veg", "No peanut", "Under
// ₹300 all-in"), and the profile chips in the header.

import { allergenWord } from "@/components/ui/labels";
import type { Diet } from "@/lib/domain/diet";
import { rupees } from "./format";
import type { Applied } from "./tools";

/** A chip. `diet` chips show the diet mark before the word. */
export type Chip = { label: string; diet?: "veg" | "egg" };

/** The diet chip, or null for non-veg, which needs no chip. */
export function dietChip(diet: Diet): Chip | null {
  if (diet === "veg") return { label: "Veg", diet: "veg" };
  if (diet === "jain") return { label: "Jain", diet: "veg" };
  if (diet === "eggetarian") return { label: "Eggetarian", diet: "egg" };
  return null;
}

/**
 * The chips for what a search applied. `minSpice` comes from the search input, since
 * `applied` does not carry spice. An allergen we cannot check is said so, not ticked.
 */
export function appliedChips(applied: Applied, minSpice?: number): Chip[] {
  const chips: Chip[] = [];
  const diet = dietChip(applied.diet);
  if (diet) chips.push(diet);
  if (minSpice) chips.push({ label: `Spice ${minSpice}+` });
  for (const tag of applied.allergens) chips.push({ label: `No ${allergenWord(tag)}` });
  for (const word of applied.unverified_allergens) chips.push({ label: `${word}: can't check` });
  if (applied.max_total !== null) chips.push({ label: `Under ${rupees(applied.max_total)} all-in` });
  if (applied.eta_limit_used !== null) chips.push({ label: `Within ${applied.eta_limit_used} min` });
  return chips;
}

/** The header's profile chips: diet, saved allergens, budget per order. */
export function profileChips(profile: { diet: Diet; allergens: readonly string[]; budget_inr: number }): Chip[] {
  const chips: Chip[] = [];
  const diet = dietChip(profile.diet);
  if (diet) chips.push(diet);
  for (const tag of profile.allergens) chips.push({ label: `No ${allergenWord(tag)}` });
  chips.push({ label: `${rupees(profile.budget_inr)} / order` });
  return chips;
}
