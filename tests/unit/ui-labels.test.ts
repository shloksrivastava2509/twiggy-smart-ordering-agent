// The pure helpers behind the shared components: the words for diet marks and
// allergens (components/ui/labels.ts) and the chip toggle (components/ui/choice.ts).
import { describe, expect, it } from "vitest";
import { nextSelection } from "@/components/ui/choice";
import { allergenLine, allergenWord, dietMarkFor } from "@/components/ui/labels";

describe("dietMarkFor", () => {
  it.each([
    ["veg", "veg"],
    ["jain", "veg"],
    ["eggetarian", "egg"],
    ["nonveg", "nonveg"],
  ] as const)("%s shows the %s mark", (diet, mark) => {
    expect(dietMarkFor(diet)).toBe(mark);
  });
});

describe("allergenWord", () => {
  it("writes tags as words", () => {
    expect(allergenWord("tree_nut")).toBe("tree nut");
    expect(allergenWord("gluten")).toBe("gluten");
  });
});

describe("allergenLine", () => {
  it("lists what the dish contains and ticks the user's allergens it does not list", () => {
    expect(allergenLine(["gluten", "dairy"], ["peanut"])).toEqual({ contains: ["gluten", "dairy"], absent: ["peanut"] });
  });

  it("never ticks an allergen the dish lists", () => {
    expect(allergenLine(["tree_nut"], ["peanut", "tree_nut"])).toEqual({ contains: ["tree nut"], absent: ["peanut"] });
  });

  it("is empty for a dish with no listed allergens and a user with none", () => {
    expect(allergenLine([], [])).toEqual({ contains: [], absent: [] });
  });
});

describe("nextSelection", () => {
  it("pick-one: the tapped value replaces the old one", () => {
    expect(nextSelection(["veg"], "jain", false)).toEqual(["jain"]);
    expect(nextSelection([], "veg", false)).toEqual(["veg"]);
  });

  it("pick-any: tapping adds a value, and tapping it again removes it", () => {
    expect(nextSelection(["peanut"], "dairy", true)).toEqual(["peanut", "dairy"]);
    expect(nextSelection(["peanut", "dairy"], "peanut", true)).toEqual(["dairy"]);
  });

  it("does not change the list it was given", () => {
    const selected = ["peanut"] as const;
    nextSelection(selected, "dairy", true);
    expect(selected).toEqual(["peanut"]);
  });
});
