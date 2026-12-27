"use client";

import type { ReactNode } from "react";
import { ChoiceGroup, type Choice } from "@/components/ui/ChoiceGroup";
import { DietMark } from "@/components/ui/DietMark";
import { TextField } from "@/components/ui/TextField";
import type { AllergenTag } from "@/lib/domain/allergens";
import type { DietChoice } from "./rules";

// The diet and allergy questions, shared by sign-up (as numbered questions) and the
// profile (as "Diet" and "Allergies"). The parent holds the values.

const DIETS: readonly Choice<DietChoice>[] = [
  { value: "veg", label: <DietMark kind="veg" /> },
  { value: "eggetarian", label: "Egg too" },
  { value: "nonveg", label: "Non-veg" },
  { value: "jain", label: "Jain" },
  { value: "vegan", label: "Vegan" },
];

const ALLERGIES: readonly Choice<AllergenTag>[] = [
  { value: "peanut", label: "Peanut" },
  { value: "tree_nut", label: "Tree nuts" },
  { value: "dairy", label: "Dairy" },
  { value: "gluten", label: "Gluten" },
  { value: "soy", label: "Soy" },
  { value: "egg", label: "Egg" },
  { value: "shellfish", label: "Shellfish" },
];

type DietProps = {
  legend: ReactNode;
  value: DietChoice | "";
  onChange: (diet: DietChoice) => void;
  error?: string;
};

/** Pick one diet. Arrow keys move between the chips, as in any radio group. */
export function DietQuestion({ legend, value, onChange, error }: DietProps) {
  return (
    <ChoiceGroup
      legend={legend}
      name="diet"
      options={DIETS}
      selected={value === "" ? [] : [value]}
      onChange={([diet]) => onChange(diet)}
      required
      hint="Vegan is saved as veg, with dairy and egg added to your allergies."
      error={error}
    />
  );
}

type AllergyProps = {
  legend: ReactNode;
  /** The id of the "Something else?" box, so an error can move focus to it. */
  otherId: string;
  allergens: readonly AllergenTag[];
  other: string;
  onAllergens: (allergens: AllergenTag[]) => void;
  onOther: (text: string) => void;
  onOtherBlur: () => void;
  error?: string;
};

/** Pick any allergies, then type any others. The typed words are always kept and sent. */
export function AllergyQuestion({ legend, otherId, allergens, other, onAllergens, onOther, onOtherBlur, error }: AllergyProps) {
  return (
    <>
      <ChoiceGroup legend={legend} name="allergens" multiple options={ALLERGIES} selected={allergens} onChange={onAllergens} />
      <TextField
        id={otherId}
        label="Something else?"
        placeholder="For example: mushrooms, sesame"
        hint="Genie can’t check words it doesn’t know against menus, so it will warn you instead."
        autoComplete="off"
        value={other}
        onChange={(event) => onOther(event.target.value)}
        onBlur={onOtherBlur}
        error={error}
      />
    </>
  );
}
