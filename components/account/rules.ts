// The rules the account forms share (sign-up and profile): limits, error words, and the
// checks for the food, delivery and limit questions. Pure, so it is tested in node.
//
// The limits copy the server's (lib/config.ts, lib/domain/users.ts). Browser code imports
// server files only as types, so they are written out here, and
// tests/unit/account-forms.test.ts checks that they still match.

import type { City } from "@/lib/config";
import type { AllergenTag } from "@/lib/domain/allergens";
import type { Diet } from "@/lib/domain/diet";

export const LIMITS = {
  budgetMin: 1,
  budgetMax: 100_000,
  etaMin: 1,
  etaMax: 240,
  passwordMin: 8,
  passwordMax: 200,
  email: 254,
  name: 100,
  address: 300,
  foodNotes: 500,
  allergyCount: 30,
  allergyLength: 200,
} as const;

export const CITIES: readonly City[] = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

/** The allergy chips, in the order the spec lists them. */
export const ALLERGY_CHIPS: readonly AllergenTag[] = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

/** The diet question's answers. "vegan" is sent as it is: the server saves veg and adds dairy and egg. */
export type DietChoice = Diet | "vegan";

export const VEGAN_ALLERGIES: readonly AllergenTag[] = ["dairy", "egg"];

/** The words under a wrong field. The first six are the spec's (specs/auth.md 4). */
export const MESSAGES = {
  diet: "Choose what you eat.",
  city: "Choose your city.",
  budget: "Enter a whole number of rupees from 1 to 1,00,000.",
  eta: "Enter a whole number of minutes from 1 to 240, or tick No time limit.",
  email: "Enter an email address like name@example.com.",
  password: "Use at least 8 characters.",
  // The spec has no words for these server limits; these follow its style (docs/build-notes.md, T14).
  passwordTooLong: "Use 200 characters or fewer.",
  name: "Use 100 characters or fewer.",
  address: "Use 300 characters or fewer.",
  foodNotes: "Use 500 characters or fewer.",
  allergyTooLong: "Keep each allergy to 200 characters or fewer, and separate them with commas.",
  tooManyAllergies: "Name up to 30 allergies in all, counting the ones ticked above.",
  loginPassword: "Enter your password.",
} as const;

/** One message per wrong field. A field that is fine has no key. */
export type Errors<Field extends string> = Partial<Record<Field, string>>;

export type FoodValues = { diet: DietChoice | ""; allergens: AllergenTag[]; otherAllergens: string };
export type DeliveryValues = { city: City | ""; address: string };
export type LimitValues = { budget: string; eta: string; noEtaLimit: boolean };

export function isAllergyChip(tag: string): tag is AllergenTag {
  return (ALLERGY_CHIPS as readonly string[]).includes(tag);
}

/** The words typed in "Something else?", split at commas: "mushrooms, sesame" is two. */
export function splitAllergyWords(text: string): string[] {
  return text
    .split(",")
    .map((word) => word.trim())
    .filter((word) => word !== "");
}

/** Every allergy as the API takes it: the ticked chips, then the typed words, so none is lost. */
export function allergenList(food: FoodValues): string[] {
  const ticked = ALLERGY_CHIPS.filter((tag) => food.allergens.includes(tag));
  return [...ticked, ...splitAllergyWords(food.otherAllergens)];
}

/**
 * The form after a diet is picked. Vegan also ticks Dairy and Egg, so the user sees what the
 * server will add. Nothing is unticked when the diet changes again: removing an allergy is
 * always the user's own tap.
 */
export function chooseDiet<Values extends FoodValues>(values: Values, diet: DietChoice): Values {
  if (diet !== "vegan") return { ...values, diet };
  const added = VEGAN_ALLERGIES.filter((tag) => !values.allergens.includes(tag));
  return { ...values, diet, allergens: [...values.allergens, ...added] };
}

/** A typed number without the commas and spaces people add: "1,00,000" becomes "100000". */
export function numberText(text: string): string {
  return text.replace(/[,\s]/g, "");
}

/** The typed text as a whole number, or null if it is not one. */
export function wholeNumber(text: string): number | null {
  const digits = numberText(text);
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

function inRange(text: string, min: number, max: number): boolean {
  const number = wholeNumber(text);
  return number !== null && number >= min && number <= max;
}

export function checkFood(food: FoodValues): Errors<"diet" | "otherAllergens"> {
  const errors: Errors<"diet" | "otherAllergens"> = {};
  if (food.diet === "") errors.diet = MESSAGES.diet;
  if (splitAllergyWords(food.otherAllergens).some((word) => word.length > LIMITS.allergyLength)) {
    errors.otherAllergens = MESSAGES.allergyTooLong;
  } else if (allergenList(food).length > LIMITS.allergyCount) {
    errors.otherAllergens = MESSAGES.tooManyAllergies;
  }
  return errors;
}

// Text is sent trimmed, so the trimmed length is what the server checks.
export function checkDelivery(delivery: DeliveryValues): Errors<"city" | "address"> {
  const errors: Errors<"city" | "address"> = {};
  if (delivery.city === "") errors.city = MESSAGES.city;
  if (delivery.address.trim().length > LIMITS.address) errors.address = MESSAGES.address;
  return errors;
}

export function checkLimits(limits: LimitValues): Errors<"budget" | "eta"> {
  const errors: Errors<"budget" | "eta"> = {};
  if (!inRange(limits.budget, LIMITS.budgetMin, LIMITS.budgetMax)) errors.budget = MESSAGES.budget;
  if (!limits.noEtaLimit && !inRange(limits.eta, LIMITS.etaMin, LIMITS.etaMax)) errors.eta = MESSAGES.eta;
  return errors;
}

export function checkName(name: string): Errors<"name"> {
  return name.trim().length > LIMITS.name ? { name: MESSAGES.name } : {};
}

/** How many fields are wrong. */
export function errorCount<Field extends string>(errors: Errors<Field>): number {
  return Object.values(errors).filter(Boolean).length;
}

/** The first wrong field in form order, for moving focus to it. */
export function firstWrong<Field extends string>(errors: Errors<Field>, order: readonly Field[]): Field | undefined {
  return order.find((field) => errors[field]);
}

/** "Fix 2 things", for the error box and the save bar. */
export function fixCount(count: number): string {
  return `Fix ${count} ${count === 1 ? "thing" : "things"}`;
}

/** Edits that can fix another field: ticking No time limit fixes a bad time; unticking chips can fix too many allergies. */
const LINKED_FIELDS: Readonly<Record<string, readonly string[]>> = {
  noEtaLimit: ["eta"],
  allergens: ["otherAllergens"],
  diet: ["otherAllergens"],
};

/**
 * The errors to show after the user edits one field. That field's error (and a linked one)
 * is checked again, so it goes as soon as the field is right. No new error appears while
 * typing, and errors on other fields stay, including the server's ("email already exists").
 */
export function errorsAfterEdit<Field extends string>(shown: Errors<Field>, edited: string, now: Errors<Field>): Errors<Field> {
  const next: Errors<Field> = { ...shown };
  for (const field of [edited, ...(LINKED_FIELDS[edited] ?? [])] as Field[]) {
    if (!next[field]) continue;
    if (now[field]) next[field] = now[field];
    else delete next[field];
  }
  return next;
}
