// Session limits read from the user's own messages (lib/genie/session.ts).
import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { normalizeAllergens } from "@/lib/domain/allergens";
import {
  acceptedPrice,
  clearsBudget,
  historyFromMessages,
  readSessionLimits,
  statedAllergens,
  statedDiet,
  statedEtaLimit,
  type HistoryEntry,
} from "@/lib/genie/session";

describe("statedAllergens", () => {
  it.each([
    ["kuch spicy veg khana, 300 ke andar, no peanuts", ["peanuts"]],
    ["peanut-free pad thai under 100", ["peanut"]],
    ["I'm allergic to peanuts and mustard", ["peanuts", "mustard"]],
    ["mujhe peanut aur dairy se allergy hai", ["dairy", "peanut"]],
    ["mustard se allergy hai", ["mustard"]],
    ["I have a nut allergy", ["nut"]],
    ["no tree nuts or dairy please", ["tree nuts", "dairy"]],
    ["without cashews", ["cashews"]],
    ["egg nahi chahiye", ["egg"]],
    ["moongphali nahi", ["moongphali"]],
    ["मूंगफली नहीं", ["मूंगफली"]],
    ["paneer tikka bina dairy ke", ["dairy"]],
    ["no fish please", ["fish"]],
  ])("%j → %j", (text, expected) => expect(statedAllergens(text)).toEqual(expected));

  it.each([
    "no onions", "no spicy", "spicy nahi", "pyaaz nahi", "no, peanuts are fine", "no i want rice", "allergy",
    "ghee roast dosa", "something nice",
  ])("%j states no allergy", (text) => expect(statedAllergens(text)).toEqual([]));

  it.each([
    ["my son can't eat eggs", ["egg"]],
    ["I can't have dairy", ["dairy"]],
    ["I cannot eat gluten", ["gluten"]],
    ["I don't eat fish", ["fish"]],
    ["I'm lactose intolerant", ["dairy"]],
    ["celiac", ["gluten"]],
    ["I have coeliac disease", ["gluten"]],
    ["gluten intolerant", ["gluten"]],
    ["nothing with milk", ["dairy"]],
    ["peanuts make me sick", ["peanut"]],
  ])("%j is an allergy to %j", (text, tags) => {
    // The server maps the user's words to tags; check the words map to the right ones.
    const set = normalizeAllergens(statedAllergens(text));
    expect([...set.known, ...set.unverifiable]).toEqual(tags);
  });

  it.each([
    "I'm not allergic to peanuts", "not lactose intolerant", "I can't eat spicy food", "I don't eat onions",
    "nothing with too much oil", "late food makes me sick",
  ])("%j states no allergy", (text) => expect(statedAllergens(text)).toEqual([]));

  it("keeps an unknown word after 'intolerant to', which is explicit", () => {
    expect(statedAllergens("intolerant to mustard")).toEqual(["mustard"]);
  });

  it("reads a two-word cue once: 'se allergy' does not also read 'se' as an allergen", () => {
    expect(statedAllergens("gluten se allergy")).toEqual(["gluten"]);
  });

  it("stops a list at a comma", () => {
    expect(statedAllergens("no peanuts, dosa chahiye")).toEqual(["peanuts"]);
  });
});

describe("statedDiet", () => {
  it.each([
    ["I'm vegetarian", "veg"],
    ["main veg hoon", "veg"],
    ["sirf veg", "veg"],
    ["only veg please", "veg"],
    ["veg only", "veg"],
    ["pure veg", "veg"],
    ["I'm veg", "veg"],
    ["shakahari khana", "veg"],
    ["jain food please", "jain"],
    ["I am eggetarian", "eggetarian"],
    ["non veg biryani", "nonveg"],
    ["non-veg chalega", "nonveg"],
    ["I'm not veg", "nonveg"],
    ["not vegetarian", "nonveg"],
    ["veg or non veg, anything", "nonveg"],
  ])("%j → %j", (text, diet) => expect(statedDiet(text)).toBe(diet));

  it.each(["veg biryani", "kuch spicy veg khana", "one veg biryani and one chicken biryani", "paneer tikka"])(
    "%j states no standing diet",
    (text) => expect(statedDiet(text)).toBeNull(),
  );
});

describe("clearing and accepting a budget", () => {
  it.each(["no budget", "budget doesn't matter", "forget the budget", "koi budget nahi", "ignore the budget"])(
    "%j clears it",
    (text) => expect(clearsBudget(text)).toBe(true),
  );

  it.each(["under 300", "budget is 300", "not no budget"])("%j does not clear it", (text) => expect(clearsBudget(text)).toBe(false));

  it.each([
    ["269 chalega", 269],
    ["269 is fine", 269],
    ["₹269 theek hai", 269],
    ["ok 2,150 rupees bhi chalega", 2150],
    ["2 chalega", null],
    ["is 269 ok?", null],
    ["269 is too much", null],
  ])("acceptedPrice(%j) = %j", (text, amount) => expect(acceptedPrice(text)).toBe(amount));
});

describe("statedEtaLimit", () => {
  it.each([
    ["in 30 minutes", 30],
    ["45 min ke andar", 45],
    ["within 1 hour", 60],
    ["२० मिनट में", 20],
    ["300 ke andar", null],
    ["2 biryani", null],
    ["in 0 minutes", null],
    ["in 500 minutes", null],
  ])("%j → %j", (text, limit) => expect(statedEtaLimit(text)).toBe(limit));
});

const said = (text: string): HistoryEntry => ({ kind: "user", text });
const ORDER: HistoryEntry = { kind: "order_placed" };

describe("readSessionLimits", () => {
  it("reads the first check conversation (a bare 'veg' is not a standing diet)", () => {
    expect(readSessionLimits([said("kuch spicy veg khana, 300 ke andar, no peanuts")])).toEqual({
      allergens: ["peanuts"],
      diet: null,
      budget: { maxTotal: 300, mode: "flexible" },
      maxEtaMinutes: null,
    });
  });

  it("keeps every allergy for the whole chat, even after an order", () => {
    const limits = readSessionLimits([said("no peanuts"), said("pad thai"), ORDER, said("allergic to mustard"), said("ok")]);
    expect(limits.allergens).toEqual(["peanuts", "mustard"]);
  });

  it("drops the time limit once an order is placed", () => {
    expect(readSessionLimits([said("in 30 minutes"), ORDER, said("ab kuch meetha")]).maxEtaMinutes).toBeNull();
  });

  it("clears a budget on 'no budget' and sets it to an accepted price", () => {
    expect(readSessionLimits([said("under 100"), said("budget doesn't matter")]).budget).toBeNull();
    expect(readSessionLimits([said("strictly 100"), said("269 chalega")]).budget).toEqual({ maxTotal: 269, mode: "strict" });
    expect(readSessionLimits([said("pad thai"), said("₹269 theek hai")]).budget).toEqual({ maxTotal: 269, mode: "flexible" });
  });

  it("drops a budget once an order is placed, and takes a new one after it", () => {
    expect(readSessionLimits([said("under 300"), ORDER, said("ab kuch meetha")]).budget).toBeNull();
    expect(readSessionLimits([said("under 300"), ORDER, said("strictly 200")]).budget).toEqual({ maxTotal: 200, mode: "strict" });
  });

  it("uses the latest budget, diet and time", () => {
    const limits = readSessionLimits([
      said("I'm vegetarian, under 300 in 30 minutes"), said("actually under 400"), said("non veg chalega"), said("45 min is fine"),
    ]);
    expect(limits).toMatchObject({ diet: "nonveg", budget: { maxTotal: 400 }, maxEtaMinutes: 45 });
  });

  it("keeps a limit when a later message says nothing about it", () => {
    expect(readSessionLimits([said("sirf veg, under 300, 30 min"), said("haan")])).toMatchObject({
      diet: "veg",
      budget: { maxTotal: 300 },
      maxEtaMinutes: 30,
    });
  });
});

describe("historyFromMessages", () => {
  const user = (text: string): UIMessage => ({ id: text, role: "user", parts: [{ type: "text", text }] });

  function assistantWithPlace(state: "output-available" | "output-error", output: unknown): UIMessage {
    const part =
      state === "output-available"
        ? { type: "tool-place_order" as const, toolCallId: "c1", state, input: {}, output }
        : { type: "tool-place_order" as const, toolCallId: "c1", state, input: {}, errorText: "failed" };
    return { id: "a", role: "assistant", parts: [part] } as UIMessage;
  }

  it("keeps user text and marks successful orders only", () => {
    const history = historyFromMessages([
      user("under 300"),
      assistantWithPlace("output-available", { error: { code: "GENIE_WAIT_FOR_USER" } }),
      assistantWithPlace("output-error", null),
      assistantWithPlace("output-available", { order_id: "ord_1" }),
      user("haan"),
    ]);
    expect(history).toEqual([said("under 300"), ORDER, said("haan")]);
  });

  it("ignores assistant and system text", () => {
    const history = historyFromMessages([
      { id: "s", role: "system", parts: [{ type: "text", text: "no budget" }] },
      { id: "a", role: "assistant", parts: [{ type: "text", text: "no peanuts" }] },
    ]);
    expect(history).toEqual([]);
  });
});
