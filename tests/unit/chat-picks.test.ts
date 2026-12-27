// Genie's picks and the chips (components/chat/read/picks.ts, applied.ts, format.ts).
import { describe, expect, it } from "vitest";
import { appliedChips, profileChips } from "@/components/chat/read/applied";
import { clockTime, firstName, paymentWord, rupees, splitVariant } from "@/components/chat/read/format";
import { choosePicks, picksIn } from "@/components/chat/read/picks";
import { refusalCode, resultOf, toolCalls } from "@/components/chat/read/tools";
import { assistant, dish, refusal, restaurant, running, say, searchOutput, threw, tool } from "./chat-fixtures";

const dragon = restaurant("R069", "Dragon Kitchen 69", [
  dish("D1702", "Pav Bhaji (Regular)", 114),
  dish("D1703", "Vada Pav", 90),
  dish("D1704", "Misal Pav", 120),
]);
const chaat = restaurant("R012", "Chaat Corner", [dish("D0410", "Pani Puri (Special)", 95)]);
const tandoor = restaurant("R030", "Tandoor House", [dish("D0901", "Paneer Tikka", 260)], "North Indian");

describe("format", () => {
  it("writes rupees with Indian grouping", () => {
    expect(rupees(269)).toBe("₹269");
    expect(rupees(2424)).toBe("₹2,424");
    expect(rupees(100000)).toBe("₹1,00,000");
  });

  it("moves only size and variant words out of the name", () => {
    expect(splitVariant("Pani Puri (Special)")).toEqual({ name: "Pani Puri", variant: "Special" });
    expect(splitVariant("Veg Thali (Coastal) (Large)")).toEqual({ name: "Veg Thali (Coastal)", variant: "Large" });
    expect(splitVariant("Veg Thali (Coastal)")).toEqual({ name: "Veg Thali (Coastal)", variant: null });
    expect(splitVariant("Vada Pav")).toEqual({ name: "Vada Pav", variant: null });
  });

  it("takes the first name, or nothing", () => {
    expect(firstName("Aarav Mehta")).toBe("Aarav");
    expect(firstName("  Priya ")).toBe("Priya");
    expect(firstName(null)).toBe("");
  });

  it("says cash on delivery for COD", () => {
    expect(paymentWord("COD")).toBe("Cash on delivery");
  });

  it("writes a clock time with or without am/pm", () => {
    const iso = new Date(2026, 11, 24, 12, 42).toISOString();
    expect(clockTime(iso)).toBe("12:42 pm");
    expect(clockTime(iso, true)).toBe("12:42");
  });
});

describe("tool calls", () => {
  it("reads finished, running and failed calls", () => {
    const message = assistant(tool("view_cart", {}, { items: [] }), running("get_menu", { restaurant_id: "R1" }), threw("search_restaurants"));
    expect(toolCalls(message).map((c) => c.status)).toEqual(["done", "running", "failed"]);
    expect(toolCalls(message)[1].input).toEqual({ restaurant_id: "R1" });
  });

  it("treats a refusal as no result", () => {
    const [call] = toolCalls(assistant(tool("search_restaurants", {}, refusal("INVALID_INPUT"))));
    expect(refusalCode(call.output)).toBe("INVALID_INPUT");
    expect(resultOf(call, "search_restaurants")).toBeNull();
  });
});

describe("choosePicks", () => {
  it("takes one dish per restaurant before a second from any", () => {
    const picks = choosePicks(searchOutput([dragon, chaat, tandoor]));
    expect(picks.map((p) => p.dishId)).toEqual(["D1702", "D0410", "D0901"]);
  });

  it("fills from the same restaurant when there are fewer restaurants", () => {
    const picks = choosePicks(searchOutput([dragon, chaat]));
    expect(picks.map((p) => p.dishId)).toEqual(["D1702", "D0410", "D1703"]);
  });

  it("puts dishes over the budget or time limit last", () => {
    const over = restaurant("R1", "Over", [dish("D1", "Thali", 340, { over_requested_budget_by: 40 })]);
    const slow = restaurant("R2", "Slow", [dish("D2", "Biryani", 280, { exceeds_user_eta_limit: true })]);
    const picks = choosePicks(searchOutput([over, slow, chaat]));
    expect(picks.map((p) => p.dishId)).toEqual(["D0410", "D1", "D2"]);
  });

  it("carries the restaurant's rating and cuisine, and the all-in price", () => {
    const [pick] = choosePicks(searchOutput([tandoor]));
    expect(pick).toMatchObject({ restaurantRating: 4.0, cuisine: "North Indian", allIn: 260, restaurantName: "Tandoor House" });
  });
});

describe("picksIn", () => {
  it("is null without a search, or when every search found nothing", () => {
    expect(picksIn(assistant(say("Namaste")))).toBeNull();
    expect(picksIn(assistant(tool("search_restaurants", {}, searchOutput([]))))).toBeNull();
  });

  it("is null for a refused or failed search, never an empty card", () => {
    expect(picksIn(assistant(tool("search_restaurants", {}, refusal("INVALID_INPUT"))))).toBeNull();
    expect(picksIn(assistant(threw("search_restaurants")))).toBeNull();
  });

  it("titles the picks from what was asked", () => {
    const input = { query: "pav bhaji", veg_only: true, min_spice: 3, max_total: 300 };
    const output = searchOutput([dragon]);
    output.applied.query_words = ["pav", "bhaji"];
    const picks = picksIn(assistant(tool("search_restaurants", input, output)));
    expect(picks?.title).toBe("3 spicy veg picks for “pav bhaji” under ₹300");
    const taste = picksIn(assistant(tool("search_restaurants", { ...input, query: "spicy veg" }, searchOutput([dragon]))));
    expect(taste?.title).toBe("3 spicy veg picks under ₹300");
    expect(picks?.sub).toBeNull();
    expect(picks?.avoided).toEqual(["peanut"]);
  });

  it("says when the picks stand in for a search that found nothing", () => {
    const message = assistant(
      tool("search_restaurants", { query: "momos" }, searchOutput([])),
      tool("search_restaurants", {}, searchOutput([chaat])),
    );
    expect(picksIn(message)?.sub).toBe("A pick that fit you instead");
  });

  it("uses the last search with dishes", () => {
    const message = assistant(tool("search_restaurants", {}, searchOutput([chaat])), tool("search_restaurants", {}, searchOutput([tandoor])));
    expect(picksIn(message)?.dishes.map((d) => d.dishId)).toEqual(["D0901"]);
  });
});

describe("chips", () => {
  it("lists what a search applied", () => {
    const { applied } = searchOutput([dragon]);
    expect(appliedChips(applied, 3).map((c) => c.label)).toEqual(["Veg", "Spice 3+", "No peanut", "Under ₹300 all-in", "Within 30 min"]);
  });

  it("says when an allergen cannot be checked", () => {
    const { applied } = searchOutput([dragon]);
    const chips = appliedChips({ ...applied, unverified_allergens: ["mustard"], allergens: [] });
    expect(chips.map((c) => c.label)).toContain("mustard: can't check");
  });

  it("shows no diet chip for non-veg", () => {
    expect(profileChips({ diet: "nonveg", allergens: [], budget_inr: 500 }).map((c) => c.label)).toEqual(["₹500 / order"]);
    expect(profileChips({ diet: "jain", allergens: ["peanut"], budget_inr: 2000 }).map((c) => c.label)).toEqual([
      "Jain",
      "No peanut",
      "₹2,000 / order",
    ]);
  });
});
