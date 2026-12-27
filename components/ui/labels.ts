// The words shown for diets and allergens (direction.md 2.1: marks always carry a word,
// allergens are words). Pure functions, so they are tested in node.
// Server types are imported with `import type`, which is erased at build.

import type { AllergenTag } from "@/lib/domain/allergens";
import type { Diet } from "@/lib/domain/diet";

/** The three FSSAI-style marks. A dish's veg_type is one of these. */
export type DietKind = "veg" | "nonveg" | "egg";

export const DIET_WORD: Readonly<Record<DietKind, string>> = { veg: "Veg", nonveg: "Non-veg", egg: "Egg" };

/** The mark for a profile diet: Jain is a kind of veg, and eggetarian shows the egg mark. */
export function dietMarkFor(diet: Diet): DietKind {
  if (diet === "nonveg") return "nonveg";
  if (diet === "eggetarian") return "egg";
  return "veg";
}

/** "tree_nut" becomes "tree nut". */
export function allergenWord(tag: string): string {
  return tag.replace(/_/g, " ");
}

/**
 * What a dish's allergen line says. `contains`: the allergens the dish lists.
 * `absent`: the user's allergens it does not list, each shown with a tick ("No peanut").
 * Only dataset tags can be ticked: an allergen we cannot check never gets a tick.
 */
export function allergenLine(
  dishAllergens: readonly string[],
  avoided: readonly AllergenTag[],
): { contains: string[]; absent: string[] } {
  return {
    contains: dishAllergens.map(allergenWord),
    absent: avoided.filter((tag) => !dishAllergens.includes(tag)).map(allergenWord),
  };
}
