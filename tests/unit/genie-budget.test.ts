import { describe, expect, it } from "vitest";
import { applyBudgetMessage, parseBudget, type BudgetLimit } from "@/lib/genie/budget-parse";

const flex = (maxTotal: number): BudgetLimit => ({ maxTotal, mode: "flexible" });
const strict = (maxTotal: number): BudgetLimit => ({ maxTotal, mode: "strict" });

describe("parseBudget: English", () => {
  it.each([
    ["under 300", flex(300)],
    ["below ₹300", flex(300)],
    ["less than Rs. 300", flex(300)],
    ["within 300 rupees", flex(300)],
    ["₹300 max", strict(300)],
    ["upto 1,500", flex(1500)],
    ["budget is 500", flex(500)],
    // Our own
    ["a dessert under 150", flex(150)],
    ["up to ₹2,000", flex(2000)],
    ["Under Rs300", flex(300)],
    ["under 300rs", flex(300)],
    ["my budget is ₹500", flex(500)],
    ["under 2k", flex(2000)],
    ["under 1.5k", flex(1500)],
    ["dinner for ₹400", flex(400)],
    ["300 only", strict(300)],
    ["300 or less", flex(300)],
  ])("%s", (message, expected) => {
    expect(parseBudget(message)).toEqual(expected);
  });
});

describe("parseBudget: Hinglish and Devanagari", () => {
  it.each([
    ["300 ke andar", flex(300)],
    ["300 se kam", flex(300)],
    ["300 tak", flex(300)],
    ["300 rupaye mein", flex(300)],
    ["300 के अंदर", flex(300)],
    ["३०० से कम", flex(300)],
    // Our own
    ["kuch spicy 250 ke andar", flex(250)],
    ["₹३०० तक", flex(300)],
    ["500 ka budget hai", flex(500)],
    ["400 ke aas paas", flex(400)],
  ])("%s", (message, expected) => {
    expect(parseBudget(message)).toEqual(expected);
  });
});

describe("parseBudget: strict and flexible", () => {
  it.each([
    ["strictly under 300", strict(300)],
    ["max 300", strict(300)],
    ["maximum ₹300", strict(300)],
    ["at most 300", strict(300)],
    ["I only have 300", strict(300)],
    ["not more than 300", strict(300)],
    ["300 se zyada nahi", strict(300)],
    ["sirf 300", strict(300)],
    ["bas 300 hai", strict(300)],
    ["around 300", flex(300)],
    ["about ₹300", flex(300)],
    ["roughly 300", flex(300)],
    ["300 ke aas paas", flex(300)],
    ["under 300", flex(300)],
    // Our own
    ["under 300, hard limit", strict(300)],
    ["300 से ज़्यादा नहीं", strict(300)],
    ["no more than 450", strict(450)],
    ["under 300 and max 30 minutes", flex(300)],
  ])("%s", (message, expected) => {
    expect(parseBudget(message)).toEqual(expected);
  });
});

describe("parseBudget: numbers that are not budgets", () => {
  it.each([
    "arrives in 30 minutes",
    "30 min ke andar",
    "within 30 minutes",
    "make it 2",
    "table for 4",
    "order from Spice House 7",
    "10 biryanis",
    "rating above 4",
    "deliver by 8:30",
    "call me on 9876543210",
    "pincode 560001",
    "more than 300",
    "above 300",
    "over ₹300",
    "at least 300",
    "300 se zyada",
    // Our own
    "",
    "under",
    "something nice",
    "only 2 biryanis",
    "sirf 2 plate",
    "8 baje tak",
    "under 5 km",
    "under 1000000",
    "the 250 rupees one",
    "4.5 star and above",
    "order 10 paneer biryanis for the office",
    "chicken biryani for two",
  ])("%j gives null", (message) => {
    expect(parseBudget(message)).toBeNull();
  });
});

describe("parseBudget: several numbers in one message", () => {
  it.each([
    ["under 300 in 30 minutes", flex(300)],
    ["2 biryani 500 ke andar", flex(500)],
    ["order something spicy under 300 that arrives in 30 minutes, no peanuts", flex(300)],
    ["under 300 for 2 people", flex(300)],
    ["under 300, actually make it under 400", flex(400)],
    ["30 minute mein, 400 tak", flex(400)],
  ])("%s", (message, expected) => {
    expect(parseBudget(message)).toEqual(expected);
  });
});

describe("applyBudgetMessage", () => {
  it("the latest stated amount wins", () => {
    let limit = applyBudgetMessage(null, "something under 300");
    expect(limit).toEqual(flex(300));
    limit = applyBudgetMessage(limit, "strictly 250 please");
    expect(limit).toEqual(strict(250));
    limit = applyBudgetMessage(limit, "ok 400 tak chalega");
    expect(limit).toEqual(flex(400));
  });

  it("a message without an amount keeps the current limit", () => {
    const current = strict(300);
    expect(applyBudgetMessage(current, "make it two")).toBe(current);
    expect(applyBudgetMessage(current, "yes")).toBe(current);
    expect(applyBudgetMessage(null, "paneer please")).toBeNull();
  });
});

describe("parseBudget: more ways to say a strict limit", () => {
  it.each([
    "max budget 300", "maximum budget is 300", "max budget: 300", "my max is 300", "maximum of 300", "max of ₹300",
    "don't go over 300", "do not go over 300", "dont go above 300", "not more than 300", "my limit is 300", "hard limit 300",
    "should not exceed 300", "don't spend more than 300", "budget 300 max", "keep it under 300 max", "under 300 only",
    "300 se zyada nahi", "300 rupaye se jyada mat", "300 se upar nahi", "sirf 300 hai", "mera max budget 300 hai",
    "budget 300 hai, 300 se zyada nahi", "budget 300 se upar nahi", "300 से ऊपर नहीं",
  ])("%j is strict", (text) => expect(parseBudget(text)).toEqual(strict(300)));

  it.each([
    "under 300", "budget 300", "budget: 300", "around 300", "my budget is 300", "300 ke andar", "300 tak",
    "under 300 only veg", "under 300, max 30 minutes",
  ])("%j stays flexible", (text) => expect(parseBudget(text)).toEqual(flex(300)));

  it.each([
    "max 2 biryani", "sirf 2 plate", "not more than 30 minutes", "max 500 calories", "limit is 2 per person", "300 se zyada",
    "don't go over 40 minutes", "deliver by 8:30",
  ])("%j is no budget", (text) => expect(parseBudget(text)).toBeNull());
});
