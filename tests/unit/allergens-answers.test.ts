import { describe, expect, it } from "vitest";
import { normalizeAllergens } from "@/lib/domain/allergens";

describe('answers that mean "no allergies"', () => {
  it.each(["none", "None", " NONE. ", "nil", "N/A", "na", "nothing", "kuch nahi", "कुछ नहीं", "no", ""])("%j adds nothing", (text) => {
    expect(normalizeAllergens([text])).toEqual({ known: [], unverifiable: [] });
  });

  it("does not cancel a real allergy named next to it", () => {
    expect(normalizeAllergens(["none", "peanut"]).known).toEqual(["peanut"]);
    expect(normalizeAllergens(["nothing with egg"]).known).toEqual(["egg"]);
  });
});

describe("common words that must block, not only warn", () => {
  it.each([
    ["treenuts", "tree_nut"], ["macadamia nuts", "tree_nut"], ["brazil nuts", "tree_nut"],
    ["yogurt", "dairy"], ["yoghurt", "dairy"], ["buttermilk", "dairy"], ["whey", "dairy"],
    ["eggless", "egg"], ["suji", "gluten"], ["barley", "gluten"], ["soya sauce", "soy"],
    ["squid", "shellfish"], ["crustaceans", "shellfish"],
  ])("%s means %s", (word, tag) => {
    expect(normalizeAllergens([word])).toEqual({ known: [tag], unverifiable: [] });
  });
});
