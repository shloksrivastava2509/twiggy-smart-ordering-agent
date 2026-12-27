import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addToCart, CART_UPDATED_MESSAGE, clearCart, viewCart, type AddToCartInput } from "@/lib/domain/cart";
import { createTestDb, type TestDb } from "../helpers/db";
import { createUser, DISH, type UserOptions } from "./fixtures";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
}, 60_000);

afterAll(async () => {
  await db.close();
});

const newUser = (o: UserOptions = {}) => createUser(db, o);
const add = (userId: string, input: AddToCartInput) => addToCart({ db, userId }, input);
const view = (userId: string) => viewCart({ db, userId });

async function cartRow(userId: string) {
  const [row] = await db.query<{ restaurant_id: string | null; version: number; extra_allergens: string[]; extra_diet: string | null }>(
    `SELECT restaurant_id, version, extra_allergens, extra_diet FROM carts WHERE user_id = $1`,
    [userId],
  );
  return row;
}

describe("add_to_cart basics", () => {
  it("adds D0001 for a Bengaluru user and shows the breakdown", async () => {
    const userId = await newUser();
    const before = await cartRow(userId);
    const cart = await add(userId, { dish_id: DISH.dosa });
    expect(cart.message).toBe(CART_UPDATED_MESSAGE);
    expect(cart.restaurant).toMatchObject({ id: "R001", city: "Bengaluru" });
    expect(cart.items).toEqual([
      { dish_id: "D0001", name: "Mysore Masala Dosa", quantity: 1, unit_price: 343, line_total: 343, veg_type: "veg", allergens: [] },
    ]);
    expect(cart.breakdown).toEqual({ subtotal: 343, gst: 17, delivery_fee: 30, total: 390 });
    expect(cart.eta_minutes).toBeGreaterThan(0);
    expect(cart.warnings).toEqual([]);
    expect(cart.next_step).toMatch(/preview_order/);
    const after = await cartRow(userId);
    expect(after.version).toBe(before.version + 1);
    expect(after.restaurant_id).toBe("R001");
  });

  it("'add' adds to the line and 'set' replaces it", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa });
    expect((await add(userId, { dish_id: DISH.dosa, quantity: 2 })).items[0].quantity).toBe(3);
    expect((await add(userId, { dish_id: DISH.dosa, quantity: 5, mode: "set" })).items[0].quantity).toBe(5);
  });

  it("QUANTITY_LIMIT applies to the resulting quantity", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa, quantity: 15 });
    await expect(add(userId, { dish_id: DISH.dosa, quantity: 6 })).rejects.toMatchObject({
      code: "QUANTITY_LIMIT",
      details: { in_cart: 15, requested: 21, max: 20 },
    });
    await expect(add(userId, { dish_id: DISH.dosa, quantity: 21, mode: "set" })).rejects.toMatchObject({ code: "QUANTITY_LIMIT" });
    expect((await view(userId)).items[0].quantity).toBe(15);
    expect((await add(userId, { dish_id: DISH.dosa, quantity: 5 })).items[0].quantity).toBe(20);
  });

  it("rejects malformed input", async () => {
    const userId = await newUser();
    const bad: AddToCartInput[] = [
      { dish_id: DISH.dosa, quantity: 0 },
      { dish_id: DISH.dosa, quantity: -1 },
      { dish_id: DISH.dosa, quantity: 1.5 },
      { dish_id: DISH.dosa, mode: "replace" as never },
      { dish_id: 42 as never },
      { dish_id: DISH.dosa, diet: "vegan" as never },
    ];
    for (const input of bad) await expect(add(userId, input)).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });

  it("DISH_NOT_FOUND for unknown and malformed ids", async () => {
    const userId = await newUser();
    await expect(add(userId, { dish_id: "D9999" })).rejects.toMatchObject({ code: "DISH_NOT_FOUND" });
    await expect(add(userId, { dish_id: "pizza" })).rejects.toMatchObject({ code: "DISH_NOT_FOUND" });
  });

  it("RESTAURANT_CLOSED for a closed restaurant's dish", async () => {
    const userId = await newUser();
    await expect(add(userId, { dish_id: DISH.closedDabeli })).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
    expect((await view(userId)).items).toEqual([]);
  });
});

describe("swaps and removal", () => {
  it("set 0 removes a line; removing the last line frees the restaurant", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa });
    await add(userId, { dish_id: DISH.idli });
    const one = await add(userId, { dish_id: DISH.dosa, quantity: 0, mode: "set" });
    expect(one.items.map((i) => i.dish_id)).toEqual([DISH.idli]);
    expect(one.message).toMatch(/Removed Mysore Masala Dosa/);
    const none = await add(userId, { dish_id: DISH.idli, quantity: 0, mode: "set" });
    expect(none.items).toEqual([]);
    expect(none.restaurant).toBeNull();
    expect((await cartRow(userId)).restaurant_id).toBeNull();
    // With the restaurant freed, another restaurant needs no replace_cart.
    expect((await add(userId, { dish_id: DISH.noodles })).restaurant?.id).toBe("R019");
  });

  it("removing a dish that is not in the cart changes nothing", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa });
    const version = (await cartRow(userId)).version;
    const cart = await add(userId, { dish_id: DISH.idli, quantity: 0, mode: "set" });
    expect(cart.message).toMatch(/not in the cart; nothing changed/);
    expect((await cartRow(userId)).version).toBe(version);
  });

  it("a dish the user may no longer have can still be removed", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.lemonRice });
    await add(userId, { dish_id: DISH.dosa, avoid_allergens: ["peanut"] });
    const cart = await add(userId, { dish_id: DISH.lemonRice, quantity: 0, mode: "set" });
    expect(cart.items.map((i) => i.dish_id)).toEqual([DISH.dosa]);
  });
});

describe("one restaurant per cart", () => {
  it("CART_HAS_OTHER_RESTAURANT, then replace_cart empties the cart first", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa });
    await expect(add(userId, { dish_id: DISH.noodles })).rejects.toMatchObject({
      code: "CART_HAS_OTHER_RESTAURANT",
      nextStep: expect.stringMatching(/Only if they agree, call add_to_cart again with replace_cart: true/),
    });
    const cart = await add(userId, { dish_id: DISH.noodles, replace_cart: true });
    expect(cart.items.map((i) => i.dish_id)).toEqual([DISH.noodles]);
    expect(cart.message).toMatch(/Emptied the dishes from Chaat Hub 1/);
  });

  it("a replace_cart add refused for quantity leaves the old cart and its preview untouched", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa, quantity: 2 });
    const before = await cartRow(userId);
    await expect(add(userId, { dish_id: DISH.noodles, quantity: 25, replace_cart: true })).rejects.toMatchObject({
      code: "QUANTITY_LIMIT",
    });
    expect((await view(userId)).items.map((i) => [i.dish_id, i.quantity])).toEqual([[DISH.dosa, 2]]);
    expect(await cartRow(userId)).toMatchObject({ restaurant_id: before.restaurant_id, version: before.version });
  });

  it("replace_cart keeps the allergens stated in chat (L2)", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa, avoid_allergens: ["egg"] });
    await add(userId, { dish_id: DISH.noodles, replace_cart: true });
    expect((await cartRow(userId)).extra_allergens).toEqual(["egg"]);
    await expect(add(userId, { dish_id: DISH.eggRice })).rejects.toMatchObject({ code: "ALLERGEN_CONFLICT" });
  });
});

describe("diet and allergens", () => {
  it("DIET_CONFLICT: veg user and a chicken dish; jain user and a non-Jain dish", async () => {
    const veg = await newUser({ diet: "veg" });
    await expect(add(veg, { dish_id: DISH.chicken })).rejects.toMatchObject({ code: "DIET_CONFLICT" });
    const jain = await newUser({ diet: "jain" });
    await expect(add(jain, { dish_id: DISH.dosa })).rejects.toMatchObject({ code: "DIET_CONFLICT" });
    expect((await add(jain, { dish_id: DISH.idli })).items).toHaveLength(1);
    const egg = await newUser({ diet: "eggetarian" });
    expect((await add(egg, { dish_id: DISH.eggRice })).items).toHaveLength(1);
  });

  it("ALLERGEN_CONFLICT names the allergen and that it came from the profile", async () => {
    const userId = await newUser({ allergens: ["peanut"] });
    await expect(add(userId, { dish_id: DISH.lemonRice })).rejects.toMatchObject({
      code: "ALLERGEN_CONFLICT",
      message: expect.stringMatching(/contains peanut \(your profile\)/),
      details: { allergens: [{ allergen: "peanut", source: "profile" }] },
    });
  });

  it("ALLERGEN_CONFLICT from a chat-stated allergen says 'stated in chat'", async () => {
    const userId = await newUser();
    await expect(add(userId, { dish_id: DISH.upma, avoid_allergens: ["maida"] })).rejects.toMatchObject({
      code: "ALLERGEN_CONFLICT",
      details: { allergens: [{ allergen: "gluten", source: "session" }] },
    });
  });

  it("UNVERIFIABLE_ALLERGEN_RISK: a fish allergy and a seafood kitchen", async () => {
    const userId = await newUser({ city: "Delhi" });
    await expect(add(userId, { dish_id: DISH.seafoodThali, avoid_allergens: ["fish"] })).rejects.toMatchObject({
      code: "UNVERIFIABLE_ALLERGEN_RISK",
    });
  });

  it("an unverifiable allergen is a warning in the cart", async () => {
    const userId = await newUser({ otherAllergens: ["sesame"] });
    const cart = await add(userId, { dish_id: DISH.dosa });
    expect(cart.warnings).toEqual([expect.objectContaining({ code: "UNVERIFIED_ALLERGEN", blocking: false })]);
  });
});

describe("chat-stated limits are saved with the cart (L2)", () => {
  it("are saved even when that same add is refused", async () => {
    const userId = await newUser();
    await expect(add(userId, { dish_id: DISH.upma, avoid_allergens: ["nuts"] })).rejects.toMatchObject({ code: "ALLERGEN_CONFLICT" });
    expect((await cartRow(userId)).extra_allergens).toEqual(["peanut", "tree_nut"]);
    // A later add without arguments is still checked against them.
    await expect(add(userId, { dish_id: DISH.lemonRice })).rejects.toMatchObject({
      code: "ALLERGEN_CONFLICT",
      details: { allergens: [{ allergen: "peanut", source: "session" }] },
    });
  });

  it("are saved even when the dish does not exist", async () => {
    const userId = await newUser();
    await expect(add(userId, { dish_id: "D9999", avoid_allergens: ["soy"], diet: "veg" })).rejects.toMatchObject({ code: "DISH_NOT_FOUND" });
    expect(await cartRow(userId)).toMatchObject({ extra_allergens: ["soy"], extra_diet: "veg" });
  });

  it("a stricter diet is saved and enforced; a looser one is ignored with a note", async () => {
    const nonveg = await newUser({ diet: "nonveg" });
    await add(nonveg, { dish_id: DISH.dosa, diet: "veg" });
    expect((await cartRow(nonveg)).extra_diet).toBe("veg");
    await expect(add(nonveg, { dish_id: DISH.chicken })).rejects.toMatchObject({ code: "DIET_CONFLICT" });

    const veg = await newUser({ diet: "veg" });
    await expect(add(veg, { dish_id: DISH.chicken, diet: "nonveg" })).rejects.toMatchObject({ code: "DIET_CONFLICT" });
    expect((await cartRow(veg)).extra_diet).toBeNull();
    expect((await add(veg, { dish_id: DISH.dosa, diet: "nonveg" })).notes.join(" ")).toMatch(/profile diet kept/);
  });

  it("only add: a later call cannot remove a stated allergen", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa, avoid_allergens: ["peanut"] });
    await add(userId, { dish_id: DISH.dosa, avoid_allergens: [] });
    expect((await cartRow(userId)).extra_allergens).toEqual(["peanut"]);
  });

  it("a newly stated allergen that hits a dish already in the cart is reported", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.upma });
    const cart = await add(userId, { dish_id: DISH.dosa, avoid_allergens: ["gluten"] });
    expect(cart.warnings).toContainEqual(expect.objectContaining({ code: "ALLERGEN_CONFLICT", blocking: true, dish_id: DISH.upma }));
    expect(cart.next_step).toMatch(/preview_order will refuse this cart/);
    expect(cart.next_step).toMatch(/mode 'set' and quantity 0/);
  });
});

describe("another city's dish (L6)", () => {
  it("can be added with a clear warning", async () => {
    const userId = await newUser({ city: "Bengaluru" });
    const cart = await add(userId, { dish_id: DISH.mumbaiVada });
    expect(cart.items).toHaveLength(1);
    expect(cart.message).toMatch(/Warning: .* is in Mumbai and the user is in Bengaluru; preview_order and place_order will refuse this cart \(OTHER_CITY\)/);
    expect(cart.warnings).toContainEqual(expect.objectContaining({ code: "OTHER_CITY", blocking: true }));
  });
});

describe("isolation and clearing", () => {
  it("one user's cart is invisible to another", async () => {
    const a = await newUser();
    const b = await newUser();
    await add(a, { dish_id: DISH.dosa, avoid_allergens: ["soy"] });
    expect((await view(b)).items).toEqual([]);
    await add(b, { dish_id: DISH.noodles });
    expect((await view(a)).items.map((i) => i.dish_id)).toEqual([DISH.dosa]);
    expect((await cartRow(b)).extra_allergens).toEqual([]);
  });

  it("view_cart on an empty cart", async () => {
    const userId = await newUser();
    const cart = await view(userId);
    expect(cart).toMatchObject({ restaurant: null, items: [], breakdown: null, eta_minutes: null, warnings: [] });
    expect(cart.next_step).toMatch(/The cart is empty/);
  });

  it("clearCart empties the cart, bumps the version and forgets chat limits", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa, avoid_allergens: ["egg"], diet: "veg" });
    const version = (await cartRow(userId)).version;
    const cart = await clearCart({ db, userId });
    expect(cart.items).toEqual([]);
    expect(await cartRow(userId)).toEqual({ restaurant_id: null, version: version + 1, extra_allergens: [], extra_diet: null });
  });

  it("an unknown user is UNAUTHORIZED", async () => {
    await expect(add("00000000-0000-0000-0000-000000000000", { dish_id: DISH.dosa })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
