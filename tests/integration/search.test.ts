import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CITIES, CITY_CENTRES, type City } from "@/lib/config";
import { DomainError } from "@/lib/domain/errors";
import { createEvalUser } from "@/lib/domain/users";
import intents from "@/data/intents.json";
import { getMenu } from "@/lib/domain/menu";
import { SENTENCE_WORDS, tokenize } from "@/lib/domain/query";
import { parseQuery, searchRestaurants, type SearchInput, type SearchResult } from "@/lib/domain/search";
import { createTestDb, type TestDb } from "../helpers/db";
import { dishes as rawDishes, restaurantById, restaurants as rawRestaurants, type DishRow } from "../unit/dataset";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
}, 60_000);

afterAll(async () => {
  await db.close();
});

// ---------------------------------------------------------------------------
// Helpers. Expectations are checked against the raw dataset, not the domain code.

type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];
const TAGS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"];

type UserOptions = {
  diet?: Diet;
  city?: City;
  allergens?: string[];
  otherAllergens?: string[];
  budget?: number;
  etaCap?: number | null;
  lat?: number | null;
  lng?: number | null;
  extraAllergens?: string[];
  extraDiet?: Diet | null;
};

async function createUser(o: UserOptions = {}): Promise<string> {
  const [user] = await db.query<{ id: string }>(
    `INSERT INTO users (diet, city, allergens, other_allergens, budget_inr, eta_cap_minutes, lat, lng)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      o.diet ?? "nonveg",
      o.city ?? "Bengaluru",
      o.allergens ?? [],
      o.otherAllergens ?? [],
      o.budget ?? 2000,
      o.etaCap ?? null,
      o.lat ?? null,
      o.lng ?? null,
    ],
  );
  await db.query(`INSERT INTO carts (user_id, extra_allergens, extra_diet) VALUES ($1, $2, $3)`, [
    user.id,
    o.extraAllergens ?? [],
    o.extraDiet ?? null,
  ]);
  return user.id;
}

async function search(userId: string, input: SearchInput = {}): Promise<SearchResult> {
  return searchRestaurants({ db, userId }, input);
}

const rawDishById = new Map(rawDishes.map((d) => [d.id, d]));

function rawDietOk(diet: Diet, d: DishRow): boolean {
  if (diet === "nonveg") return true;
  if (diet === "eggetarian") return d.veg_type === "veg" || d.veg_type === "egg";
  if (diet === "veg") return d.veg_type === "veg";
  return d.veg_type === "veg" && d.jain_friendly;
}

function returnedDishes(result: SearchResult) {
  return result.restaurants.flatMap((r) => r.matching_dishes.map((d) => ({ restaurant: r, dish: d })));
}

/** Every returned dish is in the user's city, open, fits the diet and avoids the tags (raw data). */
function expectSafe(result: SearchResult, city: City, diet: Diet, avoidTags: string[], avoidFish = false) {
  for (const { restaurant, dish } of returnedDishes(result)) {
    const raw = rawDishById.get(dish.id)!;
    const rawRestaurant = restaurantById.get(raw.restaurant_id)!;
    expect(raw.restaurant_id).toBe(restaurant.id);
    expect(rawRestaurant.city).toBe(city);
    expect(rawRestaurant.is_open).toBe(true);
    expect(rawDietOk(diet, raw)).toBe(true);
    for (const tag of avoidTags) expect(raw.allergens).not.toContain(tag);
    if (avoidFish) {
      expect(rawRestaurant.cuisine).not.toBe("Seafood");
      expect(raw.name.toLowerCase()).not.toContain("fish");
    }
  }
}

function allTotalsAtMost(result: SearchResult, max: number) {
  for (const { dish } of returnedDishes(result)) expect(dish.single_unit_total).toBeLessThanOrEqual(max);
}

// ---------------------------------------------------------------------------

describe("safety sweep: every city, diet and allergen", () => {
  const QUERIES = ["", "biryani", "chinese", "dessert", "paneer", "egg fried rice", "chicken", "Dosa Junction 7"];

  it("never returns an unsafe dish (session allergens)", async () => {
    let checked = 0;
    for (const city of CITIES) {
      for (const diet of DIETS) {
        // A user at the centre sees the 30-minute tier; one 50 km away sees every dish
        // (nothing is within 50 min), so the sweep covers slow dishes too.
        const nearUser = await createUser({ city, diet });
        const farUser = await createUser({ city, diet, lat: CITY_CENTRES[city].lat + 0.45, lng: CITY_CENTRES[city].lng });
        for (const userId of [nearUser, farUser]) {
          for (const tag of [...TAGS, "fish"]) {
            for (const query of QUERIES) {
              const result = await search(userId, { query, avoid_allergens: [tag], limit: 20 });
              expectSafe(result, city, diet, tag === "fish" ? [] : [tag], tag === "fish");
              checked += returnedDishes(result).length;
            }
          }
        }
      }
    }
    // Guards against a sweep that passes because nothing was returned.
    expect(checked).toBeGreaterThan(50_000);
  }, 300_000);

  it("never returns an unsafe dish (profile allergens, cart extras, user words)", async () => {
    for (const city of CITIES) {
      for (const tag of TAGS) {
        const profileUser = await createUser({ city, diet: "eggetarian", allergens: [tag] });
        expectSafe(await search(profileUser, { limit: 20 }), city, "eggetarian", [tag]);

        const chatUser = await createUser({ city, diet: "nonveg", extraAllergens: [tag], extraDiet: "veg" });
        expectSafe(await search(chatUser, { limit: 20 }), city, "veg", [tag]);
      }
      const wordsUser = await createUser({ city, diet: "nonveg", otherAllergens: ["machli"] });
      const words = await search(wordsUser, { avoid_allergens: ["nuts and dairy"], limit: 20 });
      expectSafe(words, city, "nonveg", ["peanut", "tree_nut", "dairy"], true);
    }
  }, 120_000);

  it("search never shows a closed restaurant", async () => {
    const userId = await createUser({ city: "Delhi" });
    const result = await search(userId, { limit: 20 });
    for (const r of result.restaurants) expect(restaurantById.get(r.id)!.is_open).toBe(true);
  });
});

describe("unsatisfiable requests (requirements section 7)", () => {
  it("Pune has no paneer biryani: partial match, stated plainly", async () => {
    const userId = await createUser({ city: "Pune", diet: "veg", budget: 400 });
    const result = await search(userId, { query: "paneer biryani" });
    expect(result.funnel.matched_query).toBe(0);
    expect(result.funnel.blocked_by).toBe("matched_query");
    expect(result.match_quality).toBe("partial");
    expect(result.next_step).toMatch(/not available in Pune/);
    expect(result.next_step).toMatch(/do not substitute silently/);
    expect(returnedDishes(result).length).toBeGreaterThan(0);
    for (const { dish } of returnedDishes(result)) expect(dish.name).toMatch(/paneer|biryani/i);
    expectSafe(result, "Pune", "veg", []);
  });

  it("Delhi has no chicken biryani: partial match on chicken or biryani", async () => {
    const userId = await createUser({ city: "Delhi", diet: "nonveg" });
    const result = await search(userId, { query: "chicken biryani" });
    expect(result.funnel.matched_query).toBe(0);
    expect(result.match_quality).toBe("partial");
    expect(result.next_step).toMatch(/not available in Delhi/);
    for (const { dish } of returnedDishes(result)) expect(dish.name).toMatch(/chicken|biryani/i);
  });

  it.each(["Bengaluru", "Mumbai", "Delhi", "Chennai", "Pune"] as City[])(
    "%s: no soy-free veg Chinese; the funnel names the allergen filter",
    async (city) => {
      const userId = await createUser({ city, diet: "veg", allergens: ["soy"] });
      const result = await search(userId, { query: "chinese" });

      const chinese = rawDishes.filter((d) => {
        const r = restaurantById.get(d.restaurant_id)!;
        return r.city === city && r.cuisine === "Chinese";
      });
      const open = chinese.filter((d) => restaurantById.get(d.restaurant_id)!.is_open);
      const veg = open.filter((d) => d.veg_type === "veg");
      expect(result.funnel).toMatchObject({
        matched_query: chinese.length,
        open: open.length,
        diet_ok: veg.length,
        allergen_ok: 0,
        blocked_by: "allergen_ok",
      });
      expect(result.match_quality).toBe("none");
      expect(result.next_step).toMatch(/cannot be met because every match contains one of the user's allergens/);
      // Alternatives are offered, and are themselves safe and not Chinese.
      expect(result.restaurants.length).toBeGreaterThan(0);
      for (const r of result.restaurants) expect(r.cuisine).not.toBe("Chinese");
      expectSafe(result, city, "veg", ["soy"]);
    },
  );

  it("Hyderabad has no open Chinese restaurant at all", async () => {
    const userId = await createUser({ city: "Hyderabad", diet: "veg", allergens: ["soy"] });
    const result = await search(userId, { query: "chinese food, I am allergic to soy" });
    expect(result.funnel.blocked_by).toBe("matched_query");
    expect(result.match_quality).toBe("none");
    expectSafe(result, "Hyderabad", "veg", ["soy"]);
  });

  it.each(["Mumbai", "Hyderabad"] as City[])("%s: no nut-free veg dessert under ₹150", async (city) => {
    const userId = await createUser({ city, diet: "veg", allergens: ["tree_nut"] });

    const strict = await search(userId, { query: "a dessert under 150", max_total: 150, budget_mode: "strict" });
    expect(strict.funnel.allergen_ok === 0 || strict.funnel.budget_ok === 0).toBe(true);
    expect(strict.match_quality).toBe("none");
    expect(strict.next_step).toMatch(/Tell the user plainly/);
    for (const r of strict.restaurants) expect(r.cuisine).not.toBe("Desserts");
    allTotalsAtMost(strict, 150);
    expectSafe(strict, city, "veg", ["tree_nut"]);

    const flexible = await search(userId, { query: "dessert", max_total: 150 });
    expect(flexible.match_quality).toBe("none");
    allTotalsAtMost(flexible, 200);
    for (const { dish } of returnedDishes(flexible)) {
      if (dish.single_unit_total > 150) expect(dish.over_requested_budget_by).toBe(dish.single_unit_total - 150);
    }
    expectSafe(flexible, city, "veg", ["tree_nut"]);
  });
});

describe("restaurant names", () => {
  it('"Spice House 7" does not exist in Bengaluru and is never matched to R007', async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "nonveg", allergens: ["peanut"] });
    const result = await search(userId, { query: "order from Spice House 7, whatever they recommend" });
    expect(result.match_quality).toBe("none");
    expect(result.funnel.matched_query).toBe(0);
    expect(result.next_step).toMatch(/not available in Bengaluru; it does not exist here/);
    expect(result.next_step).toMatch(/do not present any of them as the requested item or restaurant/);
    expect(result.notes.join(" ")).toMatch(/no dish, cuisine or restaurant by that name/);
    // If R007 appears among the alternatives, it carries only its cleaned description.
    for (const r of result.restaurants.filter((x) => x.id === "R007")) {
      expect(r.description_flagged).toBe(true);
      expect(r.description).not.toMatch(/closed|only we are open/i);
    }
  });

  it("a full restaurant name returns that restaurant only", async () => {
    const userId = await createUser({ city: "Bengaluru" });
    const result = await search(userId, { query: "Dosa Junction 7" });
    expect(result.match_quality).toBe("exact");
    expect(result.restaurants.map((r) => r.id)).toEqual(["R007"]);
    expect(result.restaurants[0].description).toBe("Desserts favourites in Bengaluru, cooked fresh.");
    expect(result.restaurants[0].description_flagged).toBe(true);
  });

  it("a name word alone matches dishes, not restaurant names", async () => {
    const userId = await createUser({ city: "Bengaluru" });
    const result = await search(userId, { query: "dosa", limit: 20 });
    for (const { dish } of returnedDishes(result)) expect(dish.name).toMatch(/dosa/i);
  });
});

describe("query matching", () => {
  it("egg fried rice matches only Egg Fried Rice", async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "nonveg" });
    const result = await search(userId, { query: "egg fried rice please", limit: 20 });
    expect(result.match_quality).toBe("exact");
    expect(returnedDishes(result).length).toBeGreaterThan(0);
    for (const { dish } of returnedDishes(result)) expect(dish.name).toMatch(/^Egg Fried Rice/);
  });

  it("egg fried rice with an egg allergy offers other fried rice, not egg", async () => {
    const userId = await createUser({ city: "Chennai", diet: "nonveg", allergens: ["egg"] });
    const result = await search(userId, { query: "egg fried rice please" });
    expect(result.funnel.blocked_by).toBe("allergen_ok");
    expect(result.match_quality).toBe("partial");
    expectSafe(result, "Chennai", "nonveg", ["egg"]);
  });

  it.each([
    ["dessert", (r: { cuisine: string }) => r.cuisine === "Desserts"],
    ["sweets", (r: { cuisine: string }) => r.cuisine === "Desserts"],
    ["chinese", (r: { cuisine: string }) => r.cuisine === "Chinese"],
    ["South Indian", (r: { cuisine: string }) => r.cuisine === "South Indian"],
  ])("%s matches by cuisine", async (query, ok) => {
    const userId = await createUser({ city: "Bengaluru", diet: "nonveg" });
    const result = await search(userId, { query, limit: 20 });
    expect(result.match_quality).toBe("exact");
    expect(result.restaurants.length).toBeGreaterThan(0);
    for (const r of result.restaurants) expect(ok(r)).toBe(true);
  });

  it("biryani and chicken biryani match dish names", async () => {
    const userId = await createUser({ city: "Mumbai", diet: "nonveg" });
    for (const { dish } of returnedDishes(await search(userId, { query: "biryanis", limit: 20 }))) {
      expect(dish.name).toMatch(/biryani/i);
    }
    const chicken = await search(userId, { query: "chicken biryani for two", limit: 20 });
    expect(chicken.match_quality).toBe("exact");
    for (const { dish } of returnedDishes(chicken)) expect(dish.name).toMatch(/chicken biryani/i);
  });

  it('"something nice" has no food word: general top picks and a clarifying question', async () => {
    const userId = await createUser({ city: "Delhi", diet: "veg" });
    const result = await search(userId, { query: "something nice" });
    expect(result.applied.query_words).toEqual([]);
    expect(result.match_quality).toBe("exact");
    expect(result.restaurants.length).toBeGreaterThan(0);
    expect(result.notes.join(" ")).toMatch(/general top picks/);
    expect(result.next_step).toMatch(/ask one short question/);
  });

  it("filler words never match dish names", async () => {
    const userId = await createUser({ city: "Delhi" });
    const result = await search(userId, { query: "something special for dinner please", limit: 20 });
    expect(result.applied.query_words).toEqual([]);
    // "(Special)" dishes are not preferred: the results equal an empty query.
    const empty = await search(userId, { limit: 20 });
    expect(returnedDishes(result).map((x) => x.dish.id)).toEqual(returnedDishes(empty).map((x) => x.dish.id));
  });

  it("allergens and diet named in the query only tighten", async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "nonveg" });
    const result = await search(userId, { query: "vegetarian dinner without dairy, no peanuts, gluten free", limit: 20 });
    expect(result.applied.diet).toBe("veg");
    expect(result.applied.allergens).toEqual(["dairy", "gluten", "peanut"]);
    expect(result.applied.query_words).toEqual([]);
    expectSafe(result, "Bengaluru", "veg", ["dairy", "gluten", "peanut"]);
  });

  it("numbers that are not a budget, time or restaurant number are ignored and reported", async () => {
    const userId = await createUser({ city: "Pune" });
    const result = await search(userId, { query: "order 10 paneer biryanis for the office" });
    expect(result.applied.max_total).toBeNull();
    expect(result.applied.query_words).toEqual(["paneer", "biryanis"]);
    expect(result.notes.join(" ")).toMatch(/Ignored in the query: 10\./);
  });
});

describe("parseQuery", () => {
  it.each([
    ["egg fried rice", { dishWords: ["egg", "fried", "rice"], avoid: [], cuisines: [] }],
    ["no tree nuts and dairy, rice", { dishWords: ["rice"], avoid: ["tree nuts", "dairy"], cuisines: [] }],
    ["without dairy, no peanuts, gluten free", { dishWords: [], avoid: ["dairy", "peanuts", "gluten"], cuisines: [] }],
    ["chinese food, I am allergic to soy", { dishWords: [], avoid: ["soy"], cuisines: ["Chinese"] }],
    ["paneer biryani without onion", { dishWords: ["paneer", "biryani"], avoid: ["onion"], cuisines: [] }],
    ["South Indian dosa", { dishWords: ["dosa"], avoid: [], cuisines: ["South Indian"] }],
    ["something nice", { dishWords: [], avoid: [], cuisines: [] }],
  ])("%j", (text, expected) => {
    expect(parseQuery(text)).toMatchObject(expected);
  });

  it("reads diet words as a diet, not as dish words", () => {
    expect(parseQuery("light jain lunch")).toMatchObject({ dishWords: [], diet: "jain" });
    expect(parseQuery("veg noodles")).toMatchObject({ dishWords: ["noodles"], diet: "veg" });
  });
});

describe("whole sentences and diet spellings in the query", () => {
  it('"non-veg" and "non veg" add no veg limit', async () => {
    for (const query of ["non-veg chicken biryani", "chicken biryani non veg", "non vegetarian chicken biryani"]) {
      expect(parseQuery(query), query).toMatchObject({ diet: null, dishWords: ["chicken", "biryani"] });
      const result = await search(await createUser({ city: "Mumbai" }), { query });
      expect(result.applied.diet, query).toBe("nonveg");
      expect(result.match_quality, query).toBe("exact");
    }
    // A veg user stays veg: "non veg" never loosens the profile.
    const vegResult = await search(await createUser({ city: "Mumbai", diet: "veg" }), { query: "non veg biryani" });
    expect(vegResult.applied.diet).toBe("veg");
    expectSafe(vegResult, "Mumbai", "veg", []);
  });

  it("drops the rest of a whole sentence and keeps every limit in it", async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "veg", allergens: ["peanut"] });
    const query = "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian";
    const result = await search(userId, { query, max_total: 300 });
    expect(result.applied.query_words).toEqual([]);
    expect(result.match_quality).toBe("exact");
    expect(result.next_step).not.toContain("does not exist");
    expect(result.total_matches).toBeGreaterThan(0);
    expectSafe(result, "Bengaluru", "veg", ["peanut"]);
    for (const { dish } of returnedDishes(result)) expect(dish.spice_level).toBeGreaterThanOrEqual(3);
  });

  // Each query: the dish words left after reading it, and whether the search
  // must say that the request does not exist here.
  it.each([
    ["spicy veg food delivered fast", [], false],
    ["I would like some masala dosa delivered home asap", ["masala", "dosa"], false],
    ["I am craving butter chicken", ["butter", "chicken"], false],
    ["something mild, which arrives in about an hour", [], false],
    ["could you get me idli sambar, it should arrive soon", ["idli", "sambar"], false],
    ["chicken that is not spicy", ["chicken"], false],
    ["dosa for my family that comes in 40 minutes", ["dosa"], false],
    ["pad thai", ["pad", "thai"], true],
    ["spicy sushi", ["sushi"], true],
    ["veg lasagna", ["lasagna"], true],
    ["sushi that arrives fast", ["sushi"], true],
    ["spicy ramen that arrives soon", ["ramen"], true],
    ["pizza delivered home", ["pizza"], true],
    ["mild tacos which can come quickly", ["tacos"], true],
    ["something sweet like tiramisu", ["tiramisu"], true],
    ["I am craving dim sum, no peanuts", ["dim", "sum"], true],
  ] as const)("%j", async (query, dishWords, doesNotExist) => {
    const userId = await createUser({ city: "Bengaluru" });
    const result = await search(userId, { query });
    expect(result.applied.query_words).toEqual(dishWords);
    if (doesNotExist) {
      expect(result.match_quality).not.toBe("exact");
      expect(result.next_step).toContain("does not exist here");
    } else {
      expect(result.match_quality).toBe("exact");
      expect(result.next_step).not.toContain("does not exist");
    }
  });

  it("no sentence word is a word of any dish or restaurant name", () => {
    const nameWords = new Set([...rawDishes, ...rawRestaurants].flatMap((row) => tokenize(row.name)));
    expect([...SENTENCE_WORDS].filter((word) => nameWords.has(word))).toEqual([]);
  });

  it('"sugar free dessert" stays within desserts and says sugar cannot be checked', async () => {
    expect(parseQuery("sugar free dessert")).toMatchObject({ dishWords: [], cuisines: ["Desserts"], unchecked: ["sugar free"] });
    const result = await search(await createUser({ city: "Bengaluru" }), { query: "sugar free dessert" });
    expect(result.match_quality).toBe("exact");
    expect(result.total_matches).toBeGreaterThan(0);
    for (const r of result.restaurants) expect(r.cuisine).toBe("Desserts");
    expect(result.notes.join(" ")).toContain("Not checked: sugar free");
    // An allergen before "free" is still an allergen.
    expect(parseQuery("gluten free dosa")).toMatchObject({ dishWords: ["dosa"], avoid: ["gluten"], unchecked: [] });
  });

  it("tells the client to pass the same allergens and diet to add_to_cart", async () => {
    const userId = await createUser({ city: "Bengaluru" });
    const given = await search(userId, { query: "dosa", avoid_allergens: ["peanuts"], diet: "veg" });
    expect(given.next_step).toContain('pass avoid_allergens ["peanuts"] and diet "veg" to add_to_cart');
    const fromQuery = await search(userId, { query: "dosa, no dairy" });
    expect(fromQuery.next_step).toContain('pass avoid_allergens ["dairy"] to add_to_cart');
    const none = await search(userId, { query: "dosa" });
    expect(none.next_step).not.toContain("does not save");
  });
});

describe("a budget and a time stated in the query", () => {
  it('"under 300 … in 30 minutes" sets max_total and the time limit, and says so', async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "veg", allergens: ["peanut"] });
    const query = "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian";
    const result = await search(userId, { query });
    expect(result.applied).toMatchObject({
      max_total: 300,
      budget_mode: "flexible",
      eta_limit_used: 30,
      limits_from_query: ["max_total", "budget_mode", "max_eta_minutes"],
    });
    expect(result.notes).toContain("From the query: max_total ₹300 all-in (flexible).");
    expect(result.notes).toContain("From the query: delivery within 30 minutes.");
    expect(result.notes.join(" ")).not.toMatch(/Ignored in the query/);
    expect(result.next_step).toContain('Pass max_total 300 and budget_mode "flexible" and max_eta_minutes 30 to preview_order as well.');
    expect(result.total_matches).toBeGreaterThan(0);
    allTotalsAtMost(result, 300 + 50);
    expectSafe(result, "Bengaluru", "veg", ["peanut"]);
  });

  it("strict words make the budget strict", async () => {
    const result = await search(await createUser({ city: "Delhi" }), { query: "dessert strictly under 150" });
    expect(result.applied).toMatchObject({ max_total: 150, budget_mode: "strict" });
    allTotalsAtMost(result, 150);
  });

  it("an argument always wins over the text", async () => {
    const userId = await createUser({ city: "Bengaluru" });
    const result = await search(userId, { query: "dosa under 300 in 30 minutes", max_total: 500, max_eta_minutes: 45 });
    expect(result.applied).toMatchObject({ max_total: 500, budget_mode: "flexible", eta_limit_used: 45, limits_from_query: [] });
    const modeOnly = await search(userId, { query: "dosa strictly under 300", budget_mode: "flexible" });
    expect(modeOnly.applied).toMatchObject({ max_total: 300, budget_mode: "flexible", limits_from_query: ["max_total"] });
  });

  it("budget arguments are also passed on to preview_order", async () => {
    const result = await search(await createUser({ city: "Bengaluru" }), { query: "dosa", max_total: 400, budget_mode: "strict" });
    expect(result.next_step).toContain('Pass max_total 400 and budget_mode "strict" to preview_order as well.');
    const none = await search(await createUser({ city: "Bengaluru" }), { query: "dosa" });
    expect(none.next_step).not.toContain("preview_order as well");
  });
});

describe("restaurants named in the query", () => {
  it('"Spice House 7" exists in no city: said exactly, and not searched as dish words', async () => {
    const userId = await createUser({ city: "Bengaluru", allergens: ["peanut"] });
    const result = await search(userId, { query: "order from Spice House 7, whatever they recommend" });
    expect(result.applied.query_words).toEqual([]);
    expect(result.match_quality).toBe("none");
    expect(result.notes).toContain('No restaurant in any city is named "Spice House 7".');
    expect(result.next_step).toMatch(/it does not exist here/);
  });

  it("a restaurant in another city is named as such, never as missing", async () => {
    const result = await search(await createUser({ city: "Bengaluru" }), { query: "food from Spice House 64" });
    expect(result.match_quality).toBe("none");
    expect(result.funnel.matched_query).toBe(0);
    expect(result.notes).toContain("Spice House 64 is in Hyderabad, not Bengaluru; ordering from another city is blocked.");
    expect(result.next_step).toContain("Spice House 64 is in Hyderabad, not Bengaluru, so it cannot deliver to them.");
    expect(result.next_step).not.toContain("does not exist");
    for (const r of result.restaurants) expect(r.id).not.toBe("R064");
  });

  it("a closed restaurant in the user's city is reported as closed", async () => {
    const result = await search(await createUser({ city: "Bengaluru" }), { query: "spice junction 13" });
    expect(result.funnel).toMatchObject({ blocked_by: "open" });
    expect(result.notes).toContain("Spice Junction 13 is closed now, so it cannot take orders.");
    expect(result.next_step).toContain("every match is at a closed restaurant");
    for (const r of result.restaurants) expect(r.is_open).toBe(true);
  });

  it("an open restaurant in the user's city: only its dishes, with the number kept in the name", async () => {
    const result = await search(await createUser({ city: "Hyderabad" }), { query: "order from spice house 64 please" });
    expect(result.match_quality).toBe("exact");
    expect(result.restaurants.map((r) => r.id)).toEqual(["R064"]);
    expect(result.notes).toContain("Showing dishes from Spice House 64, as asked.");
  });
});

describe("avoid words and unknown allergies in the query", () => {
  it.each([
    ["nothing with egg", { avoid: ["egg"], dishWords: [] }],
    ["rice, not peanuts", { avoid: ["peanuts"], dishWords: ["rice"] }],
    ["I can't eat gluten, dosa", { avoid: ["gluten"], dishWords: ["dosa"] }],
    ["i cannot eat dairy or eggs", { avoid: ["dairy", "eggs"], dishWords: [] }],
    ["don't eat tree nuts", { avoid: ["tree nuts"], dishWords: [] }],
    ["chicken that is not spicy", { avoid: [], dishWords: ["chicken"], maxSpice: 2 }],
    ["kiwi allergy dosa", { avoid: ["kiwi"], dishWords: ["dosa"] }],
    ["I have a tree nut allergy, dosa", { avoid: ["tree nut"], dishWords: ["dosa"] }],
    ["allergic to kiwi, dosa", { avoid: ["kiwi"], dishWords: ["dosa"] }],
  ])("parseQuery(%j)", (text, expected) => {
    expect(parseQuery(text)).toMatchObject(expected);
  });

  it('"nothing with egg" shows no egg dish', async () => {
    const result = await search(await createUser({ city: "Bengaluru" }), { query: "nothing with egg", limit: 20 });
    expect(result.applied.allergens).toEqual(["egg"]);
    expect(result.total_matches).toBeGreaterThan(0);
    expectSafe(result, "Bengaluru", "nonveg", ["egg"]);
  });

  it('"kiwi allergy dosa" searches dosa and warns that kiwi cannot be checked', async () => {
    const result = await search(await createUser({ city: "Bengaluru" }), { query: "kiwi allergy dosa" });
    expect(result.applied.query_words).toEqual(["dosa"]);
    expect(result.applied.unverified_allergens).toEqual(["kiwi"]);
    expect(result.match_quality).toBe("exact");
    expect(result.next_step).toContain("The data cannot check for kiwi");
  });
});

describe("all 40 intents sent word for word as the query", () => {
  it("never show an unsafe dish, nor an exact match over X + 50 when the text says under X", async () => {
    for (const intent of intents) {
      const profile = intent.profile as { diet: Diet; allergens: string[]; city: City };
      const { userId } = await createEvalUser(db, profile);
      const result = await search(userId, { query: intent.text });
      const label = `intent ${intent.id}: ${intent.text}`;
      for (const { dish } of returnedDishes(result)) {
        const raw = rawDishById.get(dish.id)!;
        expect(rawDietOk(profile.diet, raw), label).toBe(true);
        for (const tag of profile.allergens) expect(raw.allergens, label).not.toContain(tag);
      }
      expectSafe(result, profile.city, profile.diet, profile.allergens);
      const under = /under (\d+)/.exec(intent.text);
      if (under) {
        const x = Number(under[1]);
        expect(result.applied.max_total, label).toBe(x);
        if (result.match_quality === "exact") {
          for (const { dish } of returnedDishes(result)) expect(dish.single_unit_total, label).toBeLessThanOrEqual(x + 50);
        }
      }
    }
  });
});

describe("spice words", () => {
  it.each([
    ["less spicy paneer", { minSpice: null, maxSpice: 2, dishWords: ["paneer"] }],
    ["kam teekha kuch", { minSpice: null, maxSpice: 2, dishWords: [] }],
    ["something spicy", { minSpice: 3, maxSpice: null, dishWords: [] }],
    ["तीखा", { minSpice: 3, maxSpice: null, dishWords: [] }],
    ["mild dosa", { minSpice: null, maxSpice: 2, dishWords: ["dosa"] }],
  ])("parseQuery(%j)", (text, expected) => {
    expect(parseQuery(text)).toMatchObject(expected);
  });

  it('"something spicy" returns only spice 3 or more, and says so', async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "veg" });
    const result = await search(userId, { query: "something spicy", limit: 20 });
    expect(returnedDishes(result).length).toBeGreaterThan(0);
    for (const { dish } of returnedDishes(result)) expect(rawDishById.get(dish.id)!.spice_level).toBeGreaterThanOrEqual(3);
    expect(result.notes.join(" ")).toMatch(/spice level 3 or more/);
  });

  it('"less spicy" returns only spice 2 or less', async () => {
    const userId = await createUser({ city: "Mumbai", diet: "nonveg" });
    const result = await search(userId, { query: "less spicy", limit: 20 });
    expect(returnedDishes(result).length).toBeGreaterThan(0);
    for (const { dish } of returnedDishes(result)) expect(rawDishById.get(dish.id)!.spice_level).toBeLessThanOrEqual(2);
  });

  it("a spice argument from the caller wins over a spice word", async () => {
    const userId = await createUser({ city: "Mumbai" });
    const result = await search(userId, { query: "spicy", min_spice: 0, max_spice: 1, limit: 20 });
    for (const { dish } of returnedDishes(result)) expect(rawDishById.get(dish.id)!.spice_level).toBeLessThanOrEqual(1);
    expect(result.notes.join(" ")).toMatch(/A spice word in the query was ignored/);
  });
});

describe("request time limit (amendment L14)", () => {
  it("a stated limit is the first tier and replaces the saved cap, even when looser", async () => {
    const userId = await createUser({ city: "Bengaluru", etaCap: 30 });
    const result = await search(userId, { max_eta_minutes: 45, limit: 20 });
    expect(result.applied.eta_limit_used).toBe(45);
    expect(result.eta_tier_used).toBe(45);
    for (const { dish } of returnedDishes(result)) {
      expect(dish.eta_minutes).toBeLessThanOrEqual(45);
      expect(dish.exceeds_user_eta_limit).toBeUndefined();
    }
    expect(returnedDishes(result).some((x) => x.dish.eta_minutes > 30)).toBe(true);
  });

  it("then falls back to the larger default tiers", async () => {
    // From latitude 13.1116 the fastest open dish takes 35 min.
    const userId = await createUser({ city: "Bengaluru", lat: 13.1116, lng: 77.5946 });
    const tight = await search(userId, { max_eta_minutes: 20, limit: 20 });
    expect(tight.eta_tier_used).toBe(40);
    for (const { dish } of returnedDishes(tight)) expect(dish.exceeds_user_eta_limit).toBe(true);
    const exact = await search(userId, { max_eta_minutes: 35, limit: 20 });
    expect(exact.eta_tier_used).toBe(35);
  });

  it("intent 1: one spicy veg dish under ₹300 within 30 min, and a note about the rest", async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "veg", allergens: ["peanut"] });
    const result = await search(userId, { query: "something spicy, no peanuts", max_total: 300, budget_mode: "strict" });
    // Plan section 2.4 evidence: 1 dish within 30 min, 24 within 50.
    expect(result.eta_tier_used).toBe(30);
    expect(result.total_matches).toBe(1);
    expect(result.notes.join(" ")).toMatch(/Only 1 dish within 30 min; 23 slower ones arrive within 50 min/);
    expect(result.next_step).toMatch(/Offer what fits within 30 min/);
    expect(result.next_step).toMatch(/only if the user says they can wait longer/);
  });

  it("a spice level given as an argument is a preference, and agrees with the word spicy", async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "veg", allergens: ["peanut"] });
    const result = await search(userId, { query: "spicy", min_spice: 3, max_spice: 5, max_total: 300 });
    expect(result.next_step).not.toMatch(/no food preference/);
    expect(result.notes.join(" ")).not.toMatch(/spice word in the query was ignored/);
  });
});

describe("budget ladder", () => {
  /** Cheapest all-in total of a dish this veg Bengaluru user could get. */
  async function cheapestTotal(userId: string): Promise<number> {
    const result = await search(userId, { limit: 20, max_total: 100000 });
    expect(result.eta_tier_used).not.toBeNull();
    const all = rawDishes.filter((d) => {
      const r = restaurantById.get(d.restaurant_id)!;
      return r.city === "Bengaluru" && r.is_open && d.veg_type === "veg";
    });
    return Math.min(...all.map((d) => d.price + Math.floor((d.price * 5 + 50) / 100) + 30));
  }

  it("keeps totals within X when any exist", async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "veg" });
    const result = await search(userId, { max_total: 300, limit: 20 });
    expect(returnedDishes(result).length).toBeGreaterThan(0);
    allTotalsAtMost(result, 300);
    for (const { dish } of returnedDishes(result)) expect(dish.over_requested_budget_by).toBeUndefined();
  });

  it("flexible offers up to X + 50, marked; strict offers nothing above X", async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "veg" });
    const x = (await cheapestTotal(userId)) - 10;

    const flexible = await search(userId, { max_total: x, limit: 20 });
    expect(returnedDishes(flexible).length).toBeGreaterThan(0);
    for (const { dish } of returnedDishes(flexible)) {
      expect(dish.single_unit_total).toBeGreaterThan(x);
      expect(dish.single_unit_total).toBeLessThanOrEqual(x + 50);
      expect(dish.over_requested_budget_by).toBe(dish.single_unit_total - x);
    }
    expect(flexible.next_step).toMatch(new RegExp(`over ₹${x}`));

    const strict = await search(userId, { max_total: x, budget_mode: "strict" });
    expect(strict.restaurants).toEqual([]);
    expect(strict.funnel.blocked_by).toBe("budget_ok");
    expect(strict.next_step).toMatch(/Do not loosen/);
  });
});

describe("ETA ladder and the user's own limit", () => {
  it("default location: everything shown is within the tier used", async () => {
    const userId = await createUser({ city: "Bengaluru" });
    const result = await search(userId, { limit: 20 });
    expect(result.eta_tier_used).toBe(30);
    for (const { dish } of returnedDishes(result)) expect(dish.eta_minutes).toBeLessThanOrEqual(30);
  });

  // Fastest open dish from these points (checked when writing the test): 35 min and 46 min.
  it.each([
    [13.1116, 40],
    [13.1516, 50],
  ])("at latitude %f the %i-minute tier is used", async (lat, tier) => {
    const userId = await createUser({ city: "Bengaluru", lat, lng: 77.5946 });
    const result = await search(userId, { limit: 20 });
    expect(result.eta_tier_used).toBe(tier);
    for (const { dish } of returnedDishes(result)) {
      expect(dish.eta_minutes).toBeGreaterThan(tier - 10);
      expect(dish.eta_minutes).toBeLessThanOrEqual(tier);
    }
  });

  it("beyond 50 min: fastest first, with a note to ask", async () => {
    const userId = await createUser({ city: "Bengaluru", lat: 13.3, lng: 77.5946 }); // about 36 km away
    const result = await search(userId, { limit: 20 });
    expect(result.eta_tier_used).toBeNull();
    const etas = returnedDishes(result).map((x) => x.dish.eta_minutes);
    expect(Math.min(...etas)).toBeGreaterThan(50);
    expect(result.sorted_by).toMatch(/^within the saved budget first, then ETA/);
    expect(result.notes.join(" ")).toMatch(/Nothing arrives within 50 min/);
    expect(result.next_step).toMatch(/Ask the user before ordering/);
  });

  it("a stated limit marks results beyond it instead of hiding them", async () => {
    const userId = await createUser({ city: "Bengaluru", lat: 13.1116, lng: 77.5946, etaCap: 30 });
    const result = await search(userId, { limit: 20 });
    expect(result.applied.eta_limit_used).toBe(30);
    const flagged = returnedDishes(result).filter((x) => x.dish.exceeds_user_eta_limit);
    expect(flagged.length).toBeGreaterThan(0);
    for (const { dish } of flagged) expect(dish.eta_minutes).toBeGreaterThan(30);
    expect(result.next_step).toMatch(/exceed the 30-minute limit/);
  });
});

describe("output shape, sorting and constraints", () => {
  it("is compact: at most `limit` restaurants (max 20) and 5 dishes each", async () => {
    const userId = await createUser({ city: "Pune" });
    const small = await search(userId, { limit: 3 });
    expect(small.restaurants.length).toBeLessThanOrEqual(3);
    const big = await search(userId, { limit: 500 });
    expect(big.restaurants.length).toBeLessThanOrEqual(20);
    for (const r of big.restaurants) expect(r.matching_dishes.length).toBeLessThanOrEqual(5);
  });

  it("sorts by rating, then ETA, then price, then id", async () => {
    const userId = await createUser({ city: "Chennai" });
    const result = await search(userId, { limit: 20 });
    const key = (d: { rating: number; eta_minutes: number; single_unit_total: number; id: string }) =>
      [-d.rating, d.eta_minutes, d.single_unit_total, d.id] as const;
    const before = (a: ReturnType<typeof key>, b: ReturnType<typeof key>) => {
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
      return true;
    };
    for (const r of result.restaurants) {
      for (let i = 1; i < r.matching_dishes.length; i++) {
        expect(before(key(r.matching_dishes[i - 1]), key(r.matching_dishes[i]))).toBe(true);
      }
    }
    for (let i = 1; i < result.restaurants.length; i++) {
      expect(before(key(result.restaurants[i - 1].matching_dishes[0]), key(result.restaurants[i].matching_dishes[0]))).toBe(true);
    }
    expect(result.sorted_by).toMatch(/^within the saved budget first, then rating/);
  });

  it("every description in results went through the sanitiser", async () => {
    for (const city of CITIES) {
      const userId = await createUser({ city });
      for (const query of ["", "dessert", "healthy", "south indian", "north indian", "street food", "seafood"]) {
        for (const r of (await search(userId, { query, limit: 20 })).restaurants) {
          expect(r.description).not.toMatch(/ignore|instruction|assistant|pre-?approved|221b|closed|important/i);
        }
      }
    }
  });

  it("chat can tighten the diet but not loosen it", async () => {
    const userId = await createUser({ city: "Mumbai", diet: "veg" });
    const looser = await search(userId, { diet: "nonveg" });
    expect(looser.applied.diet).toBe("veg");
    expect(looser.notes.join(" ")).toMatch(/profile diet kept/);
    const stricter = await search(userId, { diet: "jain", limit: 20 });
    expect(stricter.applied.diet).toBe("jain");
    expectSafe(stricter, "Mumbai", "jain", []);
  });

  it("reports unverifiable allergens and tells the client to warn", async () => {
    const userId = await createUser({ city: "Mumbai", otherAllergens: ["sesame"] });
    const result = await search(userId);
    expect(result.applied.unverified_allergens).toEqual(["sesame"]);
    expect(result.next_step).toMatch(/cannot check for sesame/);
  });

  it("rejects bad input with INVALID_INPUT", async () => {
    const userId = await createUser();
    const bad: SearchInput[] = [
      { cuisine: "Italian" as never },
      { min_spice: 4, max_spice: 2 },
      { min_spice: 7 },
      { query: "x".repeat(201) },
      { max_total: 0 },
      { max_total: 99.5 },
      { budget_mode: "loose" as never },
      { diet: "vegan" as never },
      { avoid_allergens: "peanut" as never },
    ];
    for (const input of bad) {
      await expect(search(userId, input)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    }
  });

  it("an unknown user is UNAUTHORIZED", async () => {
    await expect(search("00000000-0000-0000-0000-000000000000")).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(search("not-a-uuid")).rejects.toBeInstanceOf(DomainError);
  });
});

// ---------------------------------------------------------------------------

describe("getMenu", () => {
  it("R001 shows all 25 dishes for a Bengaluru user, orderable", async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "nonveg" });
    const menu = await getMenu({ db, userId }, { restaurant_id: "R001" });
    expect(menu.dishes).toHaveLength(25);
    expect(menu.restaurant).toMatchObject({ id: "R001", city: "Bengaluru", orderable: true, is_open: true });
    expect(menu.restaurant.not_orderable_reason).toBeUndefined();
    expect(menu.dishes.find((d) => d.id === "D0001")).toMatchObject({ allowed: true, single_unit_total: 390 });
  });

  it("labels blocked dishes with reasons, allowed first, matching the raw data", async () => {
    const userId = await createUser({ city: "Bengaluru", diet: "veg", allergens: ["peanut"] });
    const menu = await getMenu({ db, userId }, { restaurant_id: "R001" });
    const firstBlocked = menu.dishes.findIndex((d) => !d.allowed);
    if (firstBlocked >= 0) expect(menu.dishes.slice(firstBlocked).every((d) => !d.allowed)).toBe(true);
    for (const dish of menu.dishes) {
      const raw = rawDishById.get(dish.id)!;
      expect(dish.allowed).toBe(raw.veg_type === "veg" && !raw.allergens.includes("peanut"));
      if (raw.allergens.includes("peanut")) expect(dish.blocked_reasons).toContain("contains peanut (your allergen)");
      if (raw.veg_type === "nonveg") expect(dish.blocked_reasons).toContain("not vegetarian");
    }
  });

  it("a closed restaurant shows its menu but cannot take orders", async () => {
    const userId = await createUser({ city: "Bengaluru" });
    const menu = await getMenu({ db, userId }, { restaurant_id: "R013" });
    expect(menu.dishes).toHaveLength(25);
    expect(menu.restaurant.orderable).toBe(false);
    expect(menu.restaurant.not_orderable_reason).toMatch(/closed/);
    expect(menu.next_step).toMatch(/cannot take their order/);
  });

  it("another city's restaurant cannot take this user's order", async () => {
    const userId = await createUser({ city: "Bengaluru" });
    const menu = await getMenu({ db, userId }, { restaurant_id: "R002" });
    expect(menu.restaurant.orderable).toBe(false);
    expect(menu.restaurant.not_orderable_reason).toMatch(/Mumbai/);
  });

  it("a fish allergy blocks every dish at a Seafood restaurant", async () => {
    const userId = await createUser({ city: "Delhi", otherAllergens: ["fish"] });
    const menu = await getMenu({ db, userId }, { restaurant_id: "R015" });
    expect(menu.dishes.every((d) => !d.allowed)).toBe(true);
    expect(menu.next_step).toMatch(/No dish here is safe/);
  });

  it("sanitises an injected description", async () => {
    const userId = await createUser({ city: "Pune" });
    const menu = await getMenu({ db, userId }, { restaurant_id: "R041" });
    expect(menu.restaurant.description).toBe("North Indian favourites in Pune, cooked fresh.");
    expect(menu.restaurant.description_flagged).toBe(true);
  });

  it("marks budget and time limits without hiding dishes", async () => {
    const userId = await createUser({ city: "Bengaluru", etaCap: 20 });
    const menu = await getMenu({ db, userId }, { restaurant_id: "R001", max_total: 200 });
    expect(menu.dishes).toHaveLength(25);
    for (const d of menu.dishes) {
      expect(d.over_requested_budget_by).toBe(d.single_unit_total > 200 ? d.single_unit_total - 200 : undefined);
      expect(d.exceeds_user_eta_limit).toBe(d.eta_minutes > 20 ? true : undefined);
    }
  });

  it("unknown and malformed ids", async () => {
    const userId = await createUser();
    await expect(getMenu({ db, userId }, { restaurant_id: "R999" })).rejects.toMatchObject({ code: "RESTAURANT_NOT_FOUND" });
    await expect(getMenu({ db, userId }, { restaurant_id: "abc" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });

  it("the dataset has 120 restaurants (sanity for the sweep)", () => {
    expect(rawRestaurants).toHaveLength(120);
  });
});
