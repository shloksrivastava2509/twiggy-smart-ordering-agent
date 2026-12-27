import { describe, expect, it } from "vitest";
import {
  DIETS,
  LOOSER_DIET_NOTE,
  dietBlockReason,
  isDiet,
  isDishAllowedForDiet,
  resolveDiet,
  stricterDiet,
  type Diet,
} from "@/lib/domain/diet";
import { dishes } from "./dataset";

const veg = { veg_type: "veg", jain_friendly: false };
const vegJain = { veg_type: "veg", jain_friendly: true };
const egg = { veg_type: "egg", jain_friendly: false };
const meat = { veg_type: "nonveg", jain_friendly: false };

describe("isDishAllowedForDiet (plan 2.4)", () => {
  // [diet, dish, allowed]
  const table: Array<[Diet, typeof veg, string, boolean]> = [
    ["nonveg", veg, "veg", true],
    ["nonveg", egg, "egg", true],
    ["nonveg", meat, "nonveg", true],
    ["eggetarian", veg, "veg", true],
    ["eggetarian", egg, "egg", true],
    ["eggetarian", meat, "nonveg", false],
    ["veg", veg, "veg", true],
    ["veg", egg, "egg", false],
    ["veg", meat, "nonveg", false],
    ["jain", vegJain, "veg + jain_friendly", true],
    ["jain", veg, "veg, not jain_friendly", false],
    ["jain", egg, "egg", false],
    ["jain", meat, "nonveg", false],
    ["jain", { veg_type: "egg", jain_friendly: true }, "egg marked jain_friendly", false],
    ["jain", { veg_type: "nonveg", jain_friendly: true }, "nonveg marked jain_friendly", false],
  ];

  it.each(table)("%s diet with %s dish (%s) → %s", (diet, dish, _label, allowed) => {
    expect(isDishAllowedForDiet(diet, dish)).toBe(allowed);
    expect(dietBlockReason(diet, dish) === null).toBe(allowed);
  });

  it("treats an unknown veg_type as non-vegetarian (fails safe)", () => {
    const odd = { veg_type: "VEG", jain_friendly: true };
    expect(isDishAllowedForDiet("veg", odd)).toBe(false);
    expect(isDishAllowedForDiet("eggetarian", odd)).toBe(false);
    expect(isDishAllowedForDiet("jain", odd)).toBe(false);
    expect(isDishAllowedForDiet("nonveg", odd)).toBe(true);
  });

  it("gives a plain reason that names egg for a veg user", () => {
    expect(dietBlockReason("veg", egg)).toMatch(/egg/);
    expect(dietBlockReason("veg", meat)).toMatch(/not vegetarian/);
    expect(dietBlockReason("jain", veg)).toMatch(/Jain/);
  });

  it("on the dataset, every allowed dish fits the written rule", () => {
    for (const dish of dishes) {
      expect(isDishAllowedForDiet("veg", dish)).toBe(dish.veg_type === "veg");
      expect(isDishAllowedForDiet("eggetarian", dish)).toBe(dish.veg_type !== "nonveg");
      expect(isDishAllowedForDiet("jain", dish)).toBe(dish.veg_type === "veg" && dish.jain_friendly);
    }
  });
});

describe("stricterDiet", () => {
  it("ranks nonveg < eggetarian < veg < jain, in both argument orders", () => {
    const order: Diet[] = ["nonveg", "eggetarian", "veg", "jain"];
    for (let i = 0; i < order.length; i++) {
      for (let j = 0; j < order.length; j++) {
        expect(stricterDiet(order[i], order[j])).toBe(order[Math.max(i, j)]);
      }
    }
  });
});

describe("resolveDiet (chat can only tighten)", () => {
  it("keeps the profile when nothing is requested", () => {
    expect(resolveDiet("veg")).toEqual({ diet: "veg", note: null });
    expect(resolveDiet("veg", null)).toEqual({ diet: "veg", note: null });
  });

  it("applies a stricter request", () => {
    expect(resolveDiet("nonveg", "veg")).toEqual({ diet: "veg", note: null });
    expect(resolveDiet("veg", "jain")).toEqual({ diet: "jain", note: null });
  });

  it("ignores a looser request with a note", () => {
    expect(resolveDiet("veg", "nonveg")).toEqual({ diet: "veg", note: LOOSER_DIET_NOTE });
    expect(resolveDiet("jain", "eggetarian")).toEqual({ diet: "jain", note: LOOSER_DIET_NOTE });
  });

  it("treats the same diet as no change", () => {
    expect(resolveDiet("eggetarian", "eggetarian")).toEqual({ diet: "eggetarian", note: null });
  });
});

describe("isDiet", () => {
  it("accepts exactly the four diets", () => {
    for (const diet of DIETS) expect(isDiet(diet)).toBe(true);
    for (const bad of ["Veg", "vegan", "", " veg", null, undefined, 1, "constructor"]) {
      expect(isDiet(bad)).toBe(false);
    }
  });
});
