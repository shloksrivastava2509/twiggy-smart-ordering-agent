// The profile form: its values from a saved profile, its checks, and which fields changed
// (specs/profile.md 2). Pure, so it is tested in node.

import type { Profile, ProfileChanges } from "@/lib/client/api";
import {
  allergenList,
  checkDelivery,
  checkFood,
  checkLimits,
  checkName,
  isAllergyChip,
  LIMITS,
  MESSAGES,
  numberText,
  wholeNumber,
  type DeliveryValues,
  type Errors,
  type FoodValues,
  type LimitValues,
} from "./rules";

export type ProfileValues = FoodValues & DeliveryValues & LimitValues & { foodNotes: string; name: string };

/** The fields that can be wrong, in form order. */
export const PROFILE_FIELDS = ["diet", "otherAllergens", "foodNotes", "city", "address", "budget", "eta", "name"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

export function isProfileField(field: string): field is ProfileField {
  return (PROFILE_FIELDS as readonly string[]).includes(field);
}

/** What the time box shows when there is no limit, in case the user unticks No time limit. */
const ETA_WHEN_UNTICKED = "30";

/** The form for a saved profile. */
export function valuesFromProfile(profile: Profile): ProfileValues {
  return {
    diet: profile.diet,
    allergens: profile.allergens.filter(isAllergyChip),
    // A saved allergy with no chip (the server's other_allergens) goes in the text box, so it
    // is shown and sent back on the next save, never dropped.
    otherAllergens: [...profile.allergens.filter((tag) => !isAllergyChip(tag)), ...profile.other_allergens].join(", "),
    foodNotes: profile.food_notes ?? "",
    city: profile.city,
    address: profile.address_line ?? "",
    budget: String(profile.budget_inr),
    eta: profile.eta_cap_minutes === null ? ETA_WHEN_UNTICKED : String(profile.eta_cap_minutes),
    noEtaLimit: profile.eta_cap_minutes === null,
    name: profile.name ?? "",
  };
}

export function checkProfile(values: ProfileValues): Errors<ProfileField> {
  const notes: Errors<"foodNotes"> = values.foodNotes.trim().length > LIMITS.foodNotes ? { foodNotes: MESSAGES.foodNotes } : {};
  return { ...checkFood(values), ...notes, ...checkDelivery(values), ...checkLimits(values), ...checkName(values.name) };
}

/** A typed number as text: "2,000" and "02000" both give "2000". Text that is not a number stays as typed. */
function numberKey(text: string): string {
  return String(wholeNumber(text) ?? numberText(text));
}

/** The form as it would be saved, so that "2,000" for "2000", or a trailing space, is not a change. */
function comparable(values: ProfileValues) {
  return {
    name: values.name.trim(),
    diet: values.diet,
    allergens: allergenList(values).join("\n"),
    foodNotes: values.foodNotes.trim(),
    city: values.city,
    address: values.address.trim(),
    budget: numberKey(values.budget),
    eta: values.noEtaLimit ? "none" : numberKey(values.eta),
  };
}

/**
 * Only the fields that differ from the saved profile, for PATCH /api/profile. Empty means
 * nothing to save. Allergies are always sent as the whole list; an empty list clears them.
 * Numbers are sent only after checkProfile passes, so they are whole numbers then.
 */
export function profileChanges(saved: ProfileValues, current: ProfileValues): ProfileChanges {
  const before = comparable(saved);
  const after = comparable(current);
  const changes: ProfileChanges = {};
  if (after.name !== before.name) changes.name = after.name;
  if (after.diet !== before.diet && current.diet !== "") changes.diet = current.diet;
  if (after.allergens !== before.allergens) changes.allergens = allergenList(current);
  if (after.foodNotes !== before.foodNotes) changes.food_notes = after.foodNotes;
  if (after.city !== before.city && current.city !== "") changes.city = current.city;
  if (after.address !== before.address) changes.address_line = after.address;
  if (after.budget !== before.budget) changes.budget_inr = Number(after.budget);
  if (after.eta !== before.eta) changes.eta_cap_minutes = current.noEtaLimit ? null : Number(after.eta);
  return changes;
}
