import { describe, expect, it } from "vitest";
import { isAffirmative } from "@/lib/genie/affirm";
import { parseBudget } from "@/lib/genie/budget-parse";

// Phrases found while reviewing affirm.ts and budget-parse.ts by hand.
describe("isAffirmative, review cases", () => {
  it.each([
    "yes, I confirm", "yes please go ahead and place the order", "y", "ha", "haan ji bilkul theek hai order kar do",
  ])("%j is a yes", (message) => expect(isAffirmative(message)).toBe(true));

  it.each([
    "ok thanks", "ok wait", "yes and add naan", "yes to the first one", "place it tomorrow", "confirm mat karo",
    "ji nahi", "ok cancel", "confirm the address", "please", "हाँ नहीं", "I", "and",
  ])("%j is not a yes", (message) => expect(isAffirmative(message)).toBe(false));
});

describe("parseBudget, review cases", () => {
  it.each([
    ["I can't spend over 300", 300, "strict"],
    ["cannot spend more than ₹450", 450, "strict"],
    ["250 rupees hai bas", 250, "strict"],
    ["300 ke niche", 300, "flexible"],
  ])("%j", (message, maxTotal, mode) => expect(parseBudget(message)).toEqual({ maxTotal, mode }));

  it("a lower bound is still not a cap", () => {
    expect(parseBudget("kam se kam 300")).toBeNull();
    expect(parseBudget("I can spend over 300")).toBeNull();
  });
});
