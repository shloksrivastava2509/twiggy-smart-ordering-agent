// Sentences found by the second independent review: each one lost a limit the user
// stated, or invented one.
import { describe, expect, it } from "vitest";
import { normalizeAllergens } from "@/lib/domain/allergens";
import { amountsInYes, isAffirmative } from "@/lib/genie/affirm";
import { readSessionLimits, statedAllergens, statedDiet } from "@/lib/genie/session";

const tags = (text: string) => normalizeAllergens(statedAllergens(text)).known;
const budgetAfter = (...texts: string[]) => readSessionLimits(texts.map((text) => ({ kind: "user" as const, text }))).budget;

describe("allergies that were missed", () => {
  it.each([
    ["peanuts se mujhe allergy hai", ["peanut"]],
    ["mujhe peanuts se bahut allergy hai", ["peanut"]],
    ["peanut se severe allergy hai", ["peanut"]],
    ["mujhe allergy hai peanuts se", ["peanut"]],
    ["I'm allergic mostly to peanuts", ["peanut"]],
    ["I am alergic to peanuts", ["peanut"]],
    ["mujhe peanut ki alergy hai", ["peanut"]],
    ["allergic to foods containing egg", ["egg"]],
    ["allergic to peanuts and my wife to eggs", ["peanut", "egg"]],
    ["I'm not allergic to dairy but I'm allergic to peanuts", ["peanut"]],
    ["dairy se allergy nahi hai, egg se allergy hai", ["egg"]],
    ["I'm not just allergic to nuts but also dairy", ["dairy", "peanut", "tree_nut"]],
    ["peanut allergy, nahi chahiye", ["peanut"]],
  ])("%j", (text, expected) => expect(tags(text)).toEqual(expected));

  it("reads 'anything with nuts' as nuts", () => {
    expect(tags("allergic to anything with nuts")).toEqual(tags("allergic to nuts"));
    expect(statedAllergens("allergic to anything with nuts")).not.toContain("anything");
  });
});

describe("allergies the user says they do not have", () => {
  it.each([
    "I'm not allergic to dairy", "I'm no longer allergic to dairy", "I'm not at all allergic to dairy", "I was never allergic to dairy",
    "I don't have a peanut allergy", "I don't have any allergy to dairy", "I have no dairy allergy", "mujhe dairy se allergy nahi hai",
    "peanut allergy nahi hai", "mujhe paneer se koi allergy nahi hai", "I'm not allergic to dairy or egg",
  ])("%j", (text) => expect(statedAllergens(text)).toEqual([]));

  it("does not take the dish after an allergy for one more allergy", () => {
    expect(tags("allergic to soy, paneer tikka please")).toEqual(["soy"]);
    expect(tags("allergic to mustard, paneer tikka please")).toEqual([]);
  });
});

describe("refusing non-veg is a veg diet", () => {
  it.each([
    "I don't eat non-veg", "main nonveg nahi khata", "no non veg", "no nonveg please", "non veg nahi khata", "without non veg", "I never eat non veg",
  ])("%j", (text) => expect(statedDiet(text)).toBe("veg"));

  it.each(["non-veg", "I eat non veg", "no, non veg is fine", "I don't mind non veg", "not veg", "non veg nahi hai kya"])("%j is still nonveg", (text) =>
    expect(statedDiet(text)).toBe("nonveg"),
  );

  it.each(["I don't eat meat", "no meat please", "meat nahi khata"])("%j means no meat", (text) => expect(statedDiet(text)).toBe("eggetarian"));

  it("does not undo a veg diet stated earlier", () => {
    const history = ["I'm vegetarian", "I don't eat non-veg"].map((text) => ({ kind: "user" as const, text }));
    expect(readSessionLimits(history).diet).toBe("veg");
  });
});

describe("budgets", () => {
  it.each([
    ["any budget biryani strictly under 200?", 200],
    ["forget the budget, strictly under 500", 500],
    ["no budget above 250", 250],
    ["strict limit 300", 300],
    ["limit is 300", 300],
    ["cap 300", 300],
    ["300 limit", 300],
    ["₹300 ki limit hai", 300],
    ["I can't spend above 300", 300],
    ["nothing over 300", 300],
    ["nothing above ₹300", 300],
    ["never over 300", 300],
    ["300 se zyada bilkul nahi", 300],
  ])("%j is strict", (text, maxTotal) => expect(budgetAfter(text)).toEqual({ maxTotal, mode: "strict" }));

  it("keeps an earlier budget when the words are about something else", () => {
    const strict = { maxTotal: 300, mode: "strict" };
    expect(budgetAfter("strictly under 300", "no limit on spice")).toEqual(strict);
    expect(budgetAfter("strictly under 300", "any budget thali?")).toEqual(strict);
  });

  it.each(["no limit", "no limit on budget", "any budget is fine", "forget the budget", "koi budget nahi"])("%j still clears it", (text) =>
    expect(budgetAfter("strictly under 300", text)).toBeNull(),
  );

  it("does not read a time or a count as a budget", () => {
    expect(budgetAfter("limit is 30 minutes")).toBeNull();
    expect(budgetAfter("limit 2 biryani")).toBeNull();
  });
});

describe("a yes", () => {
  it.each(["ok 👎", "yes ❌", "ok 🚫", "ok ✋"])("%j is not one", (text) => expect(isAffirmative(text)).toBe(false));
  it("may carry a happy sign", () => expect(isAffirmative("yes 👍")).toBe(true));
  it("reads Devanagari digits", () => expect(amountsInYes("हाँ, २३४")).toEqual([234]));
});
