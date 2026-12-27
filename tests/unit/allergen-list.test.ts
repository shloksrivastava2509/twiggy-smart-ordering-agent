// Allergy lists in chat (statedAllergens) and in search text (parseQuery).
import { describe, expect, it } from "vitest";
import { normalizeAllergens } from "@/lib/domain/allergens";
import { parseQuery } from "@/lib/domain/query";
import { parseBudget } from "@/lib/genie/budget-parse";
import { statedAllergens } from "@/lib/genie/session";
import dishes from "@/data/dishes.json";
import intents from "@/data/intents.json";

const tagsOf = (words: string[]) => {
  const set = normalizeAllergens(words);
  return [...set.known, ...set.unverifiable].sort();
};

describe("the whole list is kept", () => {
  it.each([
    ["I'm allergic to peanuts, gluten and tree nuts. Rava upma please", ["gluten", "peanut", "tree_nut"]],
    ["allergic to peanuts, dairy", ["dairy", "peanut"]],
    ["allergic to peanuts, dairy, and soy", ["dairy", "peanut", "soy"]],
    ["allergic to peanuts & dairy", ["dairy", "peanut"]],
    ["allergic to peanuts/dairy/egg", ["dairy", "egg", "peanut"]],
    ["allergic to both peanuts and dairy", ["dairy", "peanut"]],
    ["allergic to all nuts, the dairy or any shellfish", ["dairy", "peanut", "shellfish", "tree_nut"]],
    ["allergic to dairy products, eggs", ["dairy", "egg"]],
    ["my allergies: peanut, dairy", ["dairy", "peanut"]],
    ["Allergies: peanut & soy", ["peanut", "soy"]],
    ["my allergies are peanut, dairy and egg", ["dairy", "egg", "peanut"]],
    ["I have allergies to milk, eggs", ["dairy", "egg"]],
    ["mujhe peanut, dairy aur soy se allergy hai", ["dairy", "peanut", "soy"]],
    ["peanut aur dairy dono se allergy hai", ["dairy", "peanut"]],
    ["I have a peanut, dairy and soy allergy", ["dairy", "peanut", "soy"]],
    ["I have nut and egg allergies", ["egg", "peanut", "tree_nut"]],
    ["allergic to peanuts, dairy under 300 in 30 minutes", ["dairy", "peanut"]],
    ["allergic to peanuts, sesame and dairy", ["dairy", "peanut", "sesame"]],
    ["allergic to peanut butter, eggs", ["egg", "peanut"]],
  ])("%j", (text, tags) => expect(tagsOf(statedAllergens(text))).toEqual(tags));
});

describe("dish words are not swallowed", () => {
  it.each([
    "allergic to peanuts, show me dosa",
    "allergic to peanuts, dosa chahiye",
    "allergic to peanuts, paneer tikka please",
    "allergic to peanuts, egg fried rice please",
    "allergic to peanuts, paneer chahiye",
    "allergic to peanuts, dosa and paneer",
    "I'm allergic to peanuts. Paneer and rice please",
    "peanut se allergy hai, paneer tikka dikhao",
    "paneer tikka dikhao, peanut se allergy hai",
    "no peanuts, paneer please",
  ])("%j gives peanuts only", (text) => expect(tagsOf(statedAllergens(text))).toEqual(["peanut"]));

  const names = [...new Set(dishes.map((dish) => dish.name.replace(/\(.*?\)/g, "").trim()))];
  it.each(names)("the menu's %j, before or after a shellfish or gluten allergy", (name) => {
    for (const allergen of ["gluten", "shellfish"]) {
      expect(tagsOf(statedAllergens(`allergic to ${allergen}, ${name} please`))).toEqual([allergen]);
      expect(tagsOf(statedAllergens(`${name}, ${allergen} se allergy hai`))).toEqual([allergen]);
      expect(tagsOf(parseQuery(`allergic to ${allergen}, ${name}`).avoid)).toEqual([allergen]);
      for (const text of [`no ${allergen}, ${name}`, `without ${allergen}, ${name} please`]) {
        expect(tagsOf(statedAllergens(text)), text).toEqual([allergen]);
        expect(tagsOf(parseQuery(text).avoid), text).toEqual([allergen]);
      }
      expect(tagsOf(statedAllergens(`${name}, ${allergen} nahi`))).toEqual([allergen]);
      expect(tagsOf(statedAllergens(`${name}, soy aur ${allergen} nahi`))).toEqual([allergen, "soy"].sort());
    }
  });

  it.each([
    "I have no allergies", "no allergies to nuts", "not allergic to peanuts, dairy", "check my allergies please",
    "egg, paneer and rice", "koi allergy nahi hai", "peanut chikki, paneer tikka", "mujhe egg biryani aur paneer chahiye",
  ])("%j states no allergy", (text) => expect(tagsOf(statedAllergens(text))).toEqual([]));
});

describe("lists after no, without, avoid, or before nahi", () => {
  it.each([
    ["no peanuts, dairy or soy", ["dairy", "peanut", "soy"]],
    ["no peanuts, dairy or soy please", ["dairy", "peanut", "soy"]],
    ["no peanuts, dairy, or soy, show me dosa", ["dairy", "peanut", "soy"]],
    ["no peanuts, dairy nor soy", ["dairy", "peanut", "soy"]],
    ["no peanuts, no dairy", ["dairy", "peanut"]],
    ["no peanuts, dairy, no soy", ["dairy", "peanut", "soy"]],
    ["no peanuts, butter & egg", ["dairy", "egg", "peanut"]],
    ["without egg, milk and gluten", ["dairy", "egg", "gluten"]],
    ["without egg, milk and gluten under 300", ["dairy", "egg", "gluten"]],
    ["avoid peanuts, soy", ["peanut", "soy"]],
    ["avoid peanuts, tree nuts, soy. Dosa please", ["peanut", "soy", "tree_nut"]],
    ["no peanuts, dairy or soy chaap", ["dairy", "peanut"]],
  ])("%j, in chat and in search", (text, tags) => {
    expect(tagsOf(statedAllergens(text))).toEqual(tags);
    expect(tagsOf(parseQuery(text).avoid)).toEqual(tags);
  });

  it.each([
    "no peanuts, paneer tikka please", "no peanuts, egg biryani", "no peanuts, show me dosa", "no peanuts, soy chaap",
    "no peanuts, paneer please", "no peanuts, paneer and rice please", "no peanuts, paneer, dosa chahiye",
    "no peanuts, paneer or chicken biryani", "no peanuts and paneer tikka", "no peanuts. Paneer and egg",
  ])("%j gives peanuts only, in chat and in search", (text) => {
    expect(tagsOf(statedAllergens(text))).toEqual(["peanut"]);
    expect(tagsOf(parseQuery(text).avoid)).toEqual(["peanut"]);
  });

  it.each([
    ["peanut, dairy aur soy nahi", ["dairy", "peanut", "soy"]],
    ["mujhe peanut, dairy aur soy nahi chahiye", ["dairy", "peanut", "soy"]],
    ["paneer, peanut nahi", ["peanut"]],
    ["paneer tikka, dairy aur soy nahi", ["dairy", "soy"]],
    ["paneer, gluten free", ["gluten"]],
    ["allergies - peanut, dairy", ["dairy", "peanut"]],
    ["my allergies – peanut, dairy and egg", ["dairy", "egg", "peanut"]],
    ["peanut allergy - paneer tikka please", ["peanut"]],
    ["allergic to soy, butter", ["dairy", "soy"]],
  ])("%j", (text, tags) => expect(tagsOf(statedAllergens(text))).toEqual(tags));

  it("search keeps the dish after the list", () => {
    expect(parseQuery("no peanuts, dairy or soy, upma").dishWords).toEqual(["upma"]);
    expect(parseQuery("no peanuts, egg biryani").dishWords).toEqual(["egg", "biryani"]);
    expect(parseQuery("no onion, paneer")).toMatchObject({ avoid: ["onion"], dishWords: ["paneer"] });
    expect(tagsOf(parseQuery("allergies - peanut, dairy").avoid)).toEqual(["dairy", "peanut"]);
  });
});

describe("search text", () => {
  it.each([
    ["allergic to peanuts, gluten and tree nuts, upma", ["gluten", "peanut", "tree_nut"], ["upma"]],
    ["dosa, my allergies: peanut & dairy", ["dairy", "peanut"], ["dosa"]],
    ["allergic to both soy and egg, noodles", ["egg", "soy"], ["noodles"]],
    ["allergic to soy, paneer tikka", ["soy"], ["paneer", "tikka"]],
    ["no nuts, paneer tikka", ["peanut", "tree_nut"], ["paneer", "tikka"]],
  ])("%j", (text, tags, dishWords) => {
    const parsed = parseQuery(text);
    expect(tagsOf(parsed.avoid)).toEqual(tags);
    expect(parsed.dishWords).toEqual(dishWords);
  });
});

describe("the sample intents", () => {
  const texts = [...new Set(intents.map((intent) => intent.text))];

  it("state only the allergies they name", () => {
    const stated = texts.map((text) => [text, tagsOf(statedAllergens(text))] as const).filter(([, tags]) => tags.length > 0);
    expect(Object.fromEntries(stated)).toEqual({
      "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian": ["peanut"],
      "a vegetarian dinner without dairy under 350": ["dairy"],
      "jain food, gluten free": ["gluten"],
      "chinese food, I am allergic to soy": ["soy"],
    });
  });

  it("state no strict budget", () => {
    for (const text of texts) expect(parseBudget(text)?.mode ?? "flexible", text).toBe("flexible");
  });
});
