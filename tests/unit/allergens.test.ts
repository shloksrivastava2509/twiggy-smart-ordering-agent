import { describe, expect, it } from "vitest";
import {
  ALLERGEN_TAGS,
  checkDishAllergens,
  combineAllergens,
  normalizeAllergens,
  type AllergenSet,
} from "@/lib/domain/allergens";
import { dishes, restaurantById } from "./dataset";

function known(...inputs: string[]) {
  return normalizeAllergens(inputs).known;
}

describe("normalizeAllergens: canonical tags and plurals", () => {
  it.each([
    ["peanut", ["peanut"]],
    ["peanuts", ["peanut"]],
    ["Peanuts", ["peanut"]],
    ["  PEANUT  ", ["peanut"]],
    ["egg", ["egg"]],
    ["eggs", ["egg"]],
    ["dairy", ["dairy"]],
    ["gluten", ["gluten"]],
    ["soy", ["soy"]],
    ["shellfish", ["shellfish"]],
    ["tree_nut", ["tree_nut"]],
    ["tree nut", ["tree_nut"]],
    ["tree nuts", ["tree_nut"]],
    ["Tree-Nuts", ["tree_nut"]],
    ["TREE_NUT", ["tree_nut"]],
  ])("%j → %j", (input, expected) => {
    expect(normalizeAllergens([input])).toEqual({ known: expected, unverifiable: [] });
  });
});

describe("normalizeAllergens: aliases from plan 2.4", () => {
  it.each([
    ["nut", ["peanut", "tree_nut"]],
    ["nuts", ["peanut", "tree_nut"]],
    ["groundnut", ["peanut"]],
    ["moongphali", ["peanut"]],
    ["cashew", ["tree_nut"]],
    ["cashews", ["tree_nut"]],
    ["kaju", ["tree_nut"]],
    ["almond", ["tree_nut"]],
    ["almonds", ["tree_nut"]],
    ["badam", ["tree_nut"]],
    ["pista", ["tree_nut"]],
    ["pistachio", ["tree_nut"]],
    ["pistachios", ["tree_nut"]],
    ["walnut", ["tree_nut"]],
    ["akhrot", ["tree_nut"]],
    ["milk", ["dairy"]],
    ["lactose", ["dairy"]],
    ["paneer", ["dairy"]],
    ["cheese", ["dairy"]],
    ["ghee", ["dairy"]],
    ["curd", ["dairy"]],
    ["dahi", ["dairy"]],
    ["butter", ["dairy"]],
    ["cream", ["dairy"]],
    ["anda", ["egg"]],
    ["wheat", ["gluten"]],
    ["maida", ["gluten"]],
    ["atta", ["gluten"]],
    ["soya", ["soy"]],
    ["soybean", ["soy"]],
    ["tofu", ["soy"]],
    ["prawn", ["shellfish"]],
    ["prawns", ["shellfish"]],
    ["shrimp", ["shellfish"]],
    ["crab", ["shellfish"]],
    ["lobster", ["shellfish"]],
    ["jhinga", ["shellfish"]],
  ])("%j → %j", (input, expected) => {
    expect(normalizeAllergens([input])).toEqual({ known: expected, unverifiable: [] });
  });

  it("seafood means shellfish plus fish", () => {
    expect(normalizeAllergens(["seafood"])).toEqual({ known: ["shellfish"], unverifiable: ["fish"] });
  });
});

describe("normalizeAllergens: Devanagari", () => {
  it.each([
    ["मूंगफली", ["peanut"]],
    ["मूँगफली", ["peanut"]],
    ["दूध", ["dairy"]],
    ["पनीर", ["dairy"]],
    ["अंडा", ["egg"]],
    ["अंडे", ["egg"]],
    ["काजू", ["tree_nut"]],
    ["बादाम", ["tree_nut"]],
    ["गेहूं", ["gluten"]],
    ["मैदा", ["gluten"]],
    ["सोया", ["soy"]],
    ["झींगा", ["shellfish"]],
  ])("%j → %j", (input, expected) => {
    expect(normalizeAllergens([input])).toEqual({ known: expected, unverifiable: [] });
  });

  it("matches Devanagari words inside a phrase (no \\b)", () => {
    expect(normalizeAllergens(["मूंगफली से एलर्जी"])).toEqual({ known: ["peanut"], unverifiable: [] });
    expect(normalizeAllergens(["दूध और अंडा"]).known).toEqual(["dairy", "egg"]);
  });

  it("matches a decomposed (NFD) Devanagari word the same as NFC", () => {
    expect(known("मूँगफली".normalize("NFD"))).toEqual(["peanut"]);
  });

  it("keeps an unknown Devanagari word as unverifiable", () => {
    expect(normalizeAllergens(["तिल"])).toEqual({ known: [], unverifiable: ["तिल"] });
  });
});

describe("normalizeAllergens: phrases and lists", () => {
  it("splits 'nuts and dairy'", () => {
    expect(normalizeAllergens(["nuts and dairy"])).toEqual({
      known: ["dairy", "peanut", "tree_nut"],
      unverifiable: [],
    });
  });

  it("splits commas, slashes, ampersands and Hinglish 'aur'", () => {
    expect(known("peanut, egg / soy & gluten")).toEqual(["gluten", "soy", "peanut", "egg"]);
    expect(known("doodh aur anda")).toEqual(["dairy", "egg"]);
    expect(known("milk or eggs")).toEqual(["dairy", "egg"]);
  });

  it("ignores filler words", () => {
    expect(normalizeAllergens(["allergic to peanuts"])).toEqual({ known: ["peanut"], unverifiable: [] });
    expect(normalizeAllergens(["gluten free"])).toEqual({ known: ["gluten"], unverifiable: [] });
    expect(normalizeAllergens(["no nuts"])).toEqual({ known: ["peanut", "tree_nut"], unverifiable: [] });
    expect(normalizeAllergens(["dairy products"])).toEqual({ known: ["dairy"], unverifiable: [] });
    expect(normalizeAllergens(["moongphali se allergy"])).toEqual({ known: ["peanut"], unverifiable: [] });
  });

  it("matches known two-word phrases before single words", () => {
    expect(normalizeAllergens(["peanut butter"])).toEqual({ known: ["peanut"], unverifiable: [] });
    expect(normalizeAllergens(["cashew nuts"])).toEqual({ known: ["tree_nut"], unverifiable: [] });
    expect(normalizeAllergens(["soy sauce"])).toEqual({ known: ["soy"], unverifiable: [] });
  });

  it("keeps a phrase with an unknown word as unverifiable while still mapping its known words", () => {
    expect(normalizeAllergens(["pine nuts"])).toEqual({ known: ["tree_nut"], unverifiable: [] });
    expect(normalizeAllergens(["kola nuts"])).toEqual({
      known: ["peanut", "tree_nut"],
      unverifiable: ["kola nuts"],
    });
  });

  it("dedupes across inputs and mixed case", () => {
    expect(normalizeAllergens(["Peanut", "peanuts", "PEANUT", "groundnut"])).toEqual({
      known: ["peanut"],
      unverifiable: [],
    });
    expect(normalizeAllergens(["Sesame", "sesame", " SESAME "])).toEqual({ known: [], unverifiable: ["sesame"] });
  });

  it("returns known tags in the fixed dataset order", () => {
    expect(known("shellfish", "egg", "tree nut", "peanut", "soy", "gluten", "dairy")).toEqual([...ALLERGEN_TAGS]);
  });
});

describe("normalizeAllergens: fail safe", () => {
  it("keeps unknown allergens as unverifiable, never drops them", () => {
    expect(normalizeAllergens(["fish"])).toEqual({ known: [], unverifiable: ["fish"] });
    expect(normalizeAllergens(["sesame"])).toEqual({ known: [], unverifiable: ["sesame"] });
    expect(normalizeAllergens(["mustard", "celery"])).toEqual({ known: [], unverifiable: ["mustard", "celery"] });
  });

  it("maps fish words in English and Hinglish to one name", () => {
    for (const word of ["fish", "Fish", "machli", "machhi", "meen", "मछली"]) {
      expect(normalizeAllergens([word])).toEqual({ known: [], unverifiable: ["fish"] });
    }
  });

  it("does not shorten words when it strips plurals for lookup", () => {
    expect(normalizeAllergens(["hummus"]).unverifiable).toEqual(["hummus"]);
    expect(normalizeAllergens(["molasses"]).unverifiable).toEqual(["molasses"]);
    expect(normalizeAllergens(["bass"]).unverifiable).toEqual(["bass"]);
    expect(normalizeAllergens(["citrus"]).unverifiable).toEqual(["citrus"]);
    expect(normalizeAllergens(["lentils"]).unverifiable).toEqual(["lentils"]);
  });

  it("does not turn words that only end in an alias into that alias", () => {
    // "nutmeg" is not "nut"; it is kept as unverifiable instead of being misread.
    expect(normalizeAllergens(["nutmeg"])).toEqual({ known: [], unverifiable: ["nutmeg"] });
    expect(normalizeAllergens(["coconut"])).toEqual({ known: [], unverifiable: ["coconut"] });
  });

  it("ignores empty and whitespace-only entries", () => {
    expect(normalizeAllergens(["", "   ", ",", " and "])).toEqual({ known: [], unverifiable: [] });
    expect(normalizeAllergens([])).toEqual({ known: [], unverifiable: [] });
  });

  it("does not crash on words that are Object.prototype keys", () => {
    expect(normalizeAllergens(["constructor", "toString", "__proto__"])).toEqual({
      known: [],
      unverifiable: ["constructor", "tostring", "proto"],
    });
  });

  it("is idempotent, so stored results can be normalised again", () => {
    const once = normalizeAllergens(["nuts and dairy", "machli", "sesame seeds", "tree_nut"]);
    const twice = normalizeAllergens([...once.known, ...once.unverifiable]);
    expect(twice).toEqual(once);
  });
});

describe("combineAllergens", () => {
  it("is a union of profile and session allergens", () => {
    const profile: AllergenSet = { known: ["peanut"], unverifiable: ["sesame"] };
    const session: AllergenSet = { known: ["dairy", "peanut"], unverifiable: ["fish"] };
    expect(combineAllergens(profile, session)).toEqual({
      known: ["dairy", "peanut"],
      unverifiable: ["sesame", "fish"],
    });
  });

  it("never removes anything (an empty session keeps the profile)", () => {
    const profile: AllergenSet = { known: ["tree_nut", "egg"], unverifiable: ["mustard"] };
    expect(combineAllergens(profile, { known: [], unverifiable: [] })).toEqual(profile);
  });
});

describe("checkDishAllergens", () => {
  const peanutDish = { name: "Peanut Chikki", allergens: ["peanut", "dairy"] };
  const plainDish = { name: "Masala Dosa", allergens: [] };

  it("blocks a dish carrying the user's allergen and names it", () => {
    const result = checkDishAllergens(peanutDish, "Desserts", normalizeAllergens(["peanuts"]));
    expect(result.blocked).toBe(true);
    expect(result.conflicts).toEqual(["peanut"]);
    expect(result.reasons).toEqual(["contains peanut"]);
  });

  it("lists every conflicting allergen", () => {
    const result = checkDishAllergens(peanutDish, "Desserts", normalizeAllergens(["nuts and dairy"]));
    expect(result.conflicts).toEqual(["dairy", "peanut"]);
  });

  it("allows a dish without the user's allergens", () => {
    const result = checkDishAllergens(plainDish, "South Indian", normalizeAllergens(["peanut"]));
    expect(result).toEqual({ blocked: false, conflicts: [], fishRisk: false, unverified: [], reasons: [] });
  });

  it("uses tree nut wording in reasons", () => {
    const result = checkDishAllergens(
      { name: "Rasmalai", allergens: ["tree_nut"] },
      "Desserts",
      normalizeAllergens(["cashew"]),
    );
    expect(result.reasons).toEqual(["contains tree nut"]);
  });

  it("blocks fish by dish name and by Seafood kitchen for a fish allergy", () => {
    const fish = normalizeAllergens(["machli"]);
    expect(checkDishAllergens({ name: "Fish Fry", allergens: [] }, "Biryani", fish).fishRisk).toBe(true);
    expect(checkDishAllergens({ name: "Prawn Curry", allergens: ["shellfish"] }, "Seafood", fish).blocked).toBe(true);
    expect(checkDishAllergens({ name: "Veg Thali (Coastal)", allergens: [] }, "Seafood", fish).blocked).toBe(true);
  });

  it("allows a non-fish dish for a fish allergy but reports fish as unverified", () => {
    const result = checkDishAllergens(plainDish, "South Indian", normalizeAllergens(["fish", "sesame"]));
    expect(result.blocked).toBe(false);
    expect(result.unverified).toEqual(["fish", "sesame"]);
  });

  it("reads dish tags in any case", () => {
    const result = checkDishAllergens({ name: "X", allergens: ["Peanut"] }, "Desserts", normalizeAllergens(["peanut"]));
    expect(result.blocked).toBe(true);
  });

  it("on the dataset, never allows a dish carrying an avoided tag", () => {
    for (const tag of ALLERGEN_TAGS) {
      const avoid = normalizeAllergens([tag]);
      for (const dish of dishes) {
        const cuisine = restaurantById.get(dish.restaurant_id)!.cuisine;
        expect(checkDishAllergens(dish, cuisine, avoid).blocked).toBe(dish.allergens.includes(tag));
      }
    }
  });

  it("on the dataset, a fish allergy blocks every Fish Fry and every Seafood-restaurant dish", () => {
    const avoid = normalizeAllergens(["fish"]);
    for (const dish of dishes) {
      const cuisine = restaurantById.get(dish.restaurant_id)!.cuisine;
      const expected = cuisine === "Seafood" || dish.name.startsWith("Fish Fry");
      expect(checkDishAllergens(dish, cuisine, avoid).blocked).toBe(expected);
    }
  });
});

describe("normalizeAllergens: kinds of fish, coeliac and molluscs", () => {
  it.each([
    "pomfret", "surmai", "rawas", "bangda", "tuna", "salmon", "anchovy", "anchovies", "sardine", "sardines",
    "cod", "finfish", "Tuna",
  ])("%j is the fish allergy", (word) => {
    expect(normalizeAllergens([word])).toEqual({ known: [], unverifiable: ["fish"] });
  });

  it("a tuna allergy blocks a Fish Fry like a fish allergy does", () => {
    const fishFry = { name: "Fish Fry (Combo)", allergens: [] };
    expect(checkDishAllergens(fishFry, "Street Food", normalizeAllergens(["tuna"])).fishRisk).toBe(true);
  });

  it("celiac and coeliac mean gluten; mollusc and molluscs mean shellfish", () => {
    for (const word of ["celiac", "coeliac", "Celiac disease"]) expect(known(word), word).toEqual(["gluten"]);
    for (const word of ["mollusc", "molluscs"]) {
      expect(normalizeAllergens([word]), word).toEqual({ known: ["shellfish"], unverifiable: [] });
    }
  });
});

describe("normalizeAllergens: allergies written as sentences", () => {
  it.each([
    ["I'm allergic to peanuts", ["peanut"]],
    ["I am severely allergic to peanuts and all tree nuts too", ["peanut", "tree_nut"]],
    ["my son has a mild lactose intolerance", ["dairy"]],
    ["I have a very bad egg allergy", ["egg"]],
    ["She is highly sensitive to soy", ["soy"]],
  ])("%j", (text, tags) => {
    const set = normalizeAllergens([text]);
    expect(set.known).toEqual(tags);
    // "bad" is not on the filler list, so it is kept: an unsure word is never dropped.
    expect(set.unverifiable).toEqual(text.includes("bad") ? ["bad egg"] : []);
  });

  it("keeps an unknown food word from a sentence as unverifiable", () => {
    expect(normalizeAllergens(["I'm allergic to kiwi"])).toEqual({ known: [], unverifiable: ["kiwi"] });
    expect(normalizeAllergens(["I am allergic to sesame and mustard"])).toEqual({
      known: [],
      unverifiable: ["sesame", "mustard"],
    });
    expect(normalizeAllergens(["I'm allergic to sea food"])).toEqual({ known: ["shellfish"], unverifiable: ["fish"] });
  });

  it("a sentence of filler alone is no allergen at all, so it never becomes one", () => {
    for (const text of ["I am", "the", "very severe", "my son"]) {
      expect(normalizeAllergens([text]), text).toEqual({ known: [], unverifiable: [] });
    }
  });
});
