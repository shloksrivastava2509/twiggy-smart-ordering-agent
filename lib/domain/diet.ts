// Diet rules from docs/plan.md section 2.4.

export const DIETS = ["nonveg", "eggetarian", "veg", "jain"] as const;
export type Diet = (typeof DIETS)[number];

/** Higher is stricter. */
const DIET_RANK: Readonly<Record<Diet, number>> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

/** The dish fields the diet rule reads. veg_type is a string because it comes from the database. */
export type DietDish = { veg_type: string; jain_friendly: boolean };

export const LOOSER_DIET_NOTE = "profile diet kept, because it is stricter";

export function isDiet(value: unknown): value is Diet {
  return typeof value === "string" && (DIETS as readonly string[]).includes(value);
}

/**
 * Why the dish breaks the diet, or null if it is allowed.
 * Any veg_type other than "veg" or "egg" is treated as non-vegetarian, so bad data fails safe.
 */
export function dietBlockReason(diet: Diet, dish: DietDish): string | null {
  const isVeg = dish.veg_type === "veg";
  const isEgg = dish.veg_type === "egg";

  switch (diet) {
    case "nonveg":
      return null;
    case "eggetarian":
      return isVeg || isEgg ? null : "contains meat or fish (not eggetarian)";
    case "veg":
      if (isVeg) return null;
      return isEgg ? "contains egg (not vegetarian)" : "not vegetarian";
    case "jain":
      if (!isVeg) return isEgg ? "contains egg (not Jain)" : "not vegetarian (not Jain)";
      return dish.jain_friendly === true ? null : "not Jain-friendly";
  }
}

export function isDishAllowedForDiet(diet: Diet, dish: DietDish): boolean {
  return dietBlockReason(diet, dish) === null;
}

export function stricterDiet(a: Diet, b: Diet): Diet {
  return DIET_RANK[b] > DIET_RANK[a] ? b : a;
}

/**
 * The diet to enforce when chat asks for one. Chat can only tighten the profile;
 * a looser request is ignored and the note explains why.
 */
export function resolveDiet(profile: Diet, requested?: Diet | null): { diet: Diet; note: string | null } {
  if (!requested) return { diet: profile, note: null };
  const diet = stricterDiet(profile, requested);
  const looser = DIET_RANK[requested] < DIET_RANK[profile];
  return { diet, note: looser ? LOOSER_DIET_NOTE : null };
}
