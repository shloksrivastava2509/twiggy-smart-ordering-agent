import { describe, expect, it } from "vitest";
import { statedAllergens, statedDiet } from "@/lib/genie/session";

// The data has no vegan diet, so "vegan" becomes the veg diet plus no dairy and no egg.
describe("vegan", () => {
  it.each(["I'm vegan", "vegan dessert please", "main vegan hoon"])("%j is veg without dairy and egg", (text) => {
    expect(statedDiet(text)).toBe("veg");
    expect(statedAllergens(text)).toEqual(["dairy", "egg"]);
  });

  it.each(["I'm not vegan", "non-vegan is fine"])("%j sets no limit", (text) => {
    expect(statedDiet(text)).toBeNull();
    expect(statedAllergens(text)).toEqual([]);
  });

  it("keeps an allergy stated in the same message", () => {
    expect(statedAllergens("vegan, no peanuts")).toEqual(["dairy", "egg", "peanuts"]);
  });
});
