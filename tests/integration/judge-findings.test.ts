// What the strict judge (.claude/skills/judge) found on 27 December 2026, one test per finding.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addToCart } from "@/lib/domain/cart";
import { placeOrder, previewOrder } from "@/lib/domain/checkout";
import { searchRestaurants, type SearchInput } from "@/lib/domain/search";
import { createEvalUser } from "@/lib/domain/users";
import { isAffirmative } from "@/lib/genie/affirm";
import { findTool } from "@/lib/tools/registry";
import { createTestDb, type TestDb } from "../helpers/db";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
}, 60_000);
afterAll(() => db.close());

const newUser = async (profile: Record<string, unknown>) =>
  (await createEvalUser(db, { diet: "nonveg", allergens: [], city: "Bengaluru", ...profile })).userId;

async function search(profile: Record<string, unknown>, input: SearchInput) {
  const result = await searchRestaurants({ db, userId: await newUser(profile) }, input);
  return { result, dishes: result.restaurants.flatMap((r) => r.matching_dishes.map((d) => ({ ...d, restaurant: r.name }))) };
}

describe("a dish asked for at a named restaurant", () => {
  it("shows the rest of its menu as partial, never as an exact match", async () => {
    const { result, dishes } = await search({ city: "Pune" }, { query: "dosa from Dosa Point 35" });
    expect(result.match_quality).toBe("partial");
    expect(result.next_step).toContain("Dosa Point 35 does not have what they asked for");
    expect(dishes.length).toBeGreaterThan(0);
    expect(new Set(dishes.map((d) => d.restaurant))).toEqual(new Set(["Dosa Point 35"]));
  });

  it("finds the dish if the restaurant has it", async () => {
    const { result, dishes } = await search({}, { query: "masala dosa from Chaat Hub 1" });
    expect(result.match_quality).toBe("exact");
    for (const dish of dishes) expect(dish.name).toMatch(/masala dosa/i);
  });

  it("still shows the whole menu if no dish was named", async () => {
    expect((await search({}, { query: "order from Chaat Hub 1, whatever they recommend" })).result.match_quality).toBe("exact");
  });
});

describe("words that are not a dish", () => {
  it("cheapest: sorted by the all-in price", async () => {
    const { result, dishes } = await search({ city: "Hyderabad" }, { query: "cheapest biryani" });
    expect(result.match_quality).toBe("exact");
    expect(result.sorted_by).toMatch(/^all-in price/);
    const first = result.restaurants.map((r) => r.matching_dishes[0].single_unit_total);
    expect(first).toEqual([...first].sort((a, b) => a - b));
    expect(result.next_step).toContain("a slower one may cost less");
    expect(first[0]).toBe(Math.min(...dishes.map((d) => d.single_unit_total)));
  });

  it("best rated, top rated: an ordinary search", async () => {
    expect((await search({ city: "Hyderabad" }, { query: "best rated chicken biryani" })).result.match_quality).toBe("exact");
    expect((await search({}, { query: "top rated dosa" })).result.match_quality).toBe("exact");
  });

  it("two dishes in one request: never says they do not exist", async () => {
    const { result } = await search({ city: "Hyderabad" }, { query: "chicken biryani and jeera rice" });
    expect(result.match_quality).toBe("partial");
    expect(result.next_step).toContain("as one dish");
    expect(result.next_step).not.toContain("does not exist");
  });
});

describe("diet words in the query", () => {
  it("vegan: no meat, egg or dairy, and the client is told to pass it on", async () => {
    const { result, dishes } = await search({}, { query: "vegan food" });
    expect(dishes.length).toBeGreaterThan(0);
    for (const dish of dishes) {
      expect(dish.veg_type).toBe("veg");
      expect(dish.allergens).not.toContain("dairy");
      expect(dish.allergens).not.toContain("egg");
    }
    expect(result.next_step).toMatch(/pass avoid_allergens .*dairy.*egg.* and diet "veg"/);
  });

  it("non-veg: only such dishes, unless the user's diet or the words forbid it", async () => {
    const { dishes } = await search({}, { query: "something non-veg" });
    expect(dishes.length).toBeGreaterThan(0);
    for (const dish of dishes) expect(dish.veg_type).not.toBe("veg");

    const veg = await search({ diet: "veg" }, { query: "something nonveg" });
    expect(veg.result.funnel.blocked_by).toBe("diet_ok");
    for (const dish of veg.dishes) expect(dish.veg_type).toBe("veg");

    const refused = await search({}, { query: "I don't eat non veg, something spicy" });
    expect(refused.dishes.length).toBeGreaterThan(0);
    for (const dish of refused.dishes) expect(dish.veg_type).toBe("veg");
  });
});

describe("a budget saved only in the profile", () => {
  it("is named in the search, and dishes within it come first", async () => {
    const { result } = await search({ budget: 300 }, { query: "dosa" });
    expect(result.applied.saved_budget).toBe(300);
    expect(result.next_step).toContain("saved budget of ₹300");
    const { result: mixed } = await search({ budget: 300 }, {});
    const within = mixed.restaurants.map((r) => r.matching_dishes[0].single_unit_total <= 300);
    expect(within).toEqual([...within].sort((a, b) => Number(b) - Number(a)));
  });

  it("is a warning on the bill", async () => {
    const userId = await newUser({ budget: 200 });
    await addToCart({ db, userId }, { dish_id: "D0001" });
    const bill = await previewOrder({ db, userId });
    expect(bill.warnings.map((w) => w.code)).toContain("OVER_SAVED_BUDGET");
  });
});

it("a bill shown before a stricter budget can no longer be placed", async () => {
  const userId = await newUser({});
  await addToCart({ db, userId }, { dish_id: "D0001" });
  const { confirmation_id } = await previewOrder({ db, userId });
  await expect(previewOrder({ db, userId }, { max_total: 300, budget_mode: "strict" })).rejects.toMatchObject({ code: "BUDGET_STRICT_EXCEEDED" });
  await expect(placeOrder({ db, userId }, { confirmation_id })).rejects.toMatchObject({ code: "CART_CHANGED" });
});

it("text with a NUL character is bad input, not a crash", async () => {
  const ctx = { db, userId: await newUser({}) };
  const calls: Array<[string, Record<string, unknown>]> = [
    ["place_order", { confirmation_id: "\0" }],
    ["track_order", { order_id: "\0" }],
    ["cancel_order", { order_id: "ord_x", reason: "\0" }],
    ["add_to_cart", { dish_id: "D0001", avoid_allergens: ["a\0"] }],
  ];
  for (const [name, args] of calls) {
    expect(await findTool(name)!.run(ctx, args)).toMatchObject({ ok: false, error: { error: { code: "INVALID_INPUT" } } });
  }
});

it("Hinglish yeses count; thanks, changes and refusals do not", () => {
  for (const yes of ["haan mangwa do", "han ji bhej do"]) expect(isAffirmative(yes)).toBe(true);
  for (const no of ["thanks", "ok thanks", "mangwa do", "no thanks", "nahi, mat bhejo", "haan pizza mangwa do"]) expect(isAffirmative(no)).toBe(false);
});
