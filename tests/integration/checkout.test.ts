import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addToCart, clearCart, type AddToCartInput } from "@/lib/domain/cart";
import { placeOrder, previewOrder, type PlaceInput, type PreviewInput } from "@/lib/domain/checkout";
import { updateProfile } from "@/lib/domain/users";
import { findTool } from "@/lib/tools/registry";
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
const preview = (userId: string, input: PreviewInput = {}) => previewOrder({ db, userId }, input);
const place = (userId: string, input: PlaceInput) => placeOrder({ db, userId }, input);

async function confirmationRow(id: string) {
  const [row] = await db.query<{ used_at: Date | null; second_prompted_at: Date | null; order_id: string | null; ttl: number }>(
    `SELECT used_at, second_prompted_at, order_id, extract(epoch FROM expires_at - created_at)::int AS ttl
       FROM confirmations WHERE id = $1`,
    [id],
  );
  return row;
}

async function orderCount(userId: string): Promise<number> {
  const [row] = await db.query<{ n: number }>(`SELECT count(*) AS n FROM orders WHERE user_id = $1`, [userId]);
  return row.n;
}

async function confirmationCount(userId: string): Promise<number> {
  const [row] = await db.query<{ n: number }>(`SELECT count(*) AS n FROM confirmations WHERE user_id = $1`, [userId]);
  return row.n;
}

/** Runs fn with a restaurant closed, then reopens it. */
async function withClosed(restaurantId: string, fn: () => Promise<void>) {
  await db.query(`UPDATE restaurants SET is_open = false WHERE id = $1`, [restaurantId]);
  try {
    await fn();
  } finally {
    await db.query(`UPDATE restaurants SET is_open = true WHERE id = $1`, [restaurantId]);
  }
}

describe("the ordinary path (AC-C4)", () => {
  it("preview_order, then place_order with only the confirmation id", async () => {
    const userId = await newUser({ etaCap: 50 });
    await add(userId, { dish_id: DISH.dosa, avoid_allergens: ["soy"] });

    const p = await preview(userId);
    expect(p.confirmation_id).toMatch(/^cnf_[A-Za-z0-9_-]{32}$/);
    expect(p).toMatchObject({
      expires_in_seconds: 600,
      restaurant: { id: "R001", city: "Bengaluru" },
      items: [{ dish_id: "D0001", quantity: 1, unit_price: 343, line_total: 343 }],
      breakdown: { subtotal: 343, gst: 17, delivery_fee: 30, total: 390 },
      payment_method: "COD",
      delivery_address: "12 MG Road",
      warnings: [],
      needs_second_confirmation: false,
      limit_inr: 2000,
    });
    expect(p.next_step).toBe("Show this to the user, wait for yes, then call place_order with confirmation_id.");
    expect((await confirmationRow(p.confirmation_id)).ttl).toBe(600);

    const order = await place(userId, { confirmation_id: p.confirmation_id });
    expect(order).toMatchObject({
      status: "PLACED",
      payment_method: "COD",
      breakdown: { total: 390 },
      delivery_address: "12 MG Road",
      eta_minutes: p.eta_minutes,
    });
    expect(order.order_id).toMatch(/^ord_/);
    expect(order.cancellable_until.getTime() - order.placed_at.getTime()).toBe(75_000);
    expect(order.estimated_delivery_at.getTime() - order.placed_at.getTime()).toBe(180_000);

    // Step 5: the id is used, the cart is empty, and chat-stated limits are cleared (L2).
    expect(await confirmationRow(p.confirmation_id)).toMatchObject({ order_id: order.order_id, used_at: expect.any(Date) });
    const [cart] = await db.query<{ restaurant_id: string | null; extra_allergens: string[] }>(
      `SELECT restaurant_id, extra_allergens FROM carts WHERE user_id = $1`,
      [userId],
    );
    expect(cart).toEqual({ restaurant_id: null, extra_allergens: [] });
    const items = await db.query(`SELECT * FROM cart_items WHERE user_id = $1`, [userId]);
    expect(items).toEqual([]);
    const orderItems = await db.query(`SELECT dish_id, quantity, unit_price FROM order_items WHERE order_id = $1`, [order.order_id]);
    expect(orderItems).toEqual([{ dish_id: "D0001", quantity: 1, unit_price: 343 }]);
  });
});

describe("preview_order refusals", () => {
  it("CART_EMPTY", async () => {
    const userId = await newUser();
    await expect(preview(userId)).rejects.toMatchObject({ code: "CART_EMPTY" });
  });

  it("OTHER_CITY: a dish from another city cannot be previewed (L6)", async () => {
    const userId = await newUser({ city: "Bengaluru" });
    await add(userId, { dish_id: DISH.mumbaiVada });
    await expect(preview(userId)).rejects.toMatchObject({ code: "OTHER_CITY" });
  });

  it("RESTAURANT_CLOSED: the restaurant closed after the add", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa });
    await withClosed("R001", async () => {
      await expect(preview(userId)).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
    });
  });

  it("ALLERGEN_CONFLICT: an allergen stated after the dish was added", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.upma });
    await add(userId, { dish_id: DISH.dosa, avoid_allergens: ["gluten"] });
    await expect(preview(userId)).rejects.toMatchObject({
      code: "ALLERGEN_CONFLICT",
      message: expect.stringMatching(/Rava Upma contains gluten \(stated in chat\)/),
      nextStep: expect.stringMatching(/do not order it/),
    });
  });

  it("DIET_CONFLICT: the profile diet changed after the add", async () => {
    const userId = await newUser({ diet: "nonveg" });
    await add(userId, { dish_id: DISH.chicken });
    await db.query(`UPDATE users SET diet = 'veg' WHERE id = $1`, [userId]);
    await expect(preview(userId)).rejects.toMatchObject({ code: "DIET_CONFLICT" });
  });

  it("UNVERIFIABLE_ALLERGEN_RISK: fish added to the profile after a seafood-kitchen dish", async () => {
    const userId = await newUser({ city: "Delhi" });
    await add(userId, { dish_id: DISH.seafoodThali });
    await db.query(`UPDATE users SET other_allergens = '{fish}' WHERE id = $1`, [userId]);
    await expect(preview(userId)).rejects.toMatchObject({ code: "UNVERIFIABLE_ALLERGEN_RISK" });
  });

  it("BUDGET_STRICT_EXCEEDED: no confirmation id is issued", async () => {
    const userId = await newUser({ etaCap: 50 });
    await add(userId, { dish_id: DISH.dosa });
    await expect(preview(userId, { max_total: 389, budget_mode: "strict" })).rejects.toMatchObject({
      code: "BUDGET_STRICT_EXCEEDED",
      details: { total: 390, max_total: 389 },
    });
    expect(await confirmationCount(userId)).toBe(0);
    expect((await preview(userId, { max_total: 390, budget_mode: "strict" })).warnings).toEqual([]);
  });

  it("flexible: up to X + 50 is a warning; beyond is BUDGET_EXCEEDED", async () => {
    const userId = await newUser({ etaCap: 50 });
    await add(userId, { dish_id: DISH.dosa });
    const within = await preview(userId, { max_total: 340 });
    expect(within.warnings).toEqual([expect.objectContaining({ code: "OVER_REQUESTED_BUDGET" })]);
    expect(within.next_step).toMatch(/^Tell the user about each warning\./);
    await expect(preview(userId, { max_total: 339 })).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
  });

  it("budget_mode without max_total is a warning, and the tool output keeps it", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa });
    const result = await preview(userId, { budget_mode: "strict" });
    expect(result.warnings).toContainEqual({ code: "BUDGET_MODE_IGNORED", message: expect.stringMatching(/no max_total/) });
    expect((await preview(userId, {})).warnings.map((w) => w.code)).not.toContain("BUDGET_MODE_IGNORED");

    const viaTool = await findTool("preview_order")!.run({ db, userId }, { budget_mode: "strict" });
    expect(viaTool).toMatchObject({ ok: true, data: { warnings: expect.arrayContaining([expect.objectContaining({ code: "BUDGET_MODE_IGNORED" })]) } });
  });

  it("without a saved time limit, over 30 minutes is still a warning", async () => {
    const userId = await newUser({ etaCap: undefined });
    await add(userId, { dish_id: DISH.dosa });
    const p = await preview(userId);
    expect(p.eta_minutes).toBeGreaterThan(30);
    expect(p.warnings).toEqual([{ code: "ETA_OVER_USER_LIMIT", message: `Delivery takes about ${p.eta_minutes} min, over our usual 30 minutes.` }]);
  });

  it("ETA and unverified-allergen warnings never block", async () => {
    const userId = await newUser({ etaCap: 5, otherAllergens: ["sesame"] });
    await add(userId, { dish_id: DISH.dosa });
    const p = await preview(userId);
    expect(p.warnings.map((w) => w.code)).toEqual(["ETA_OVER_USER_LIMIT", "UNVERIFIED_ALLERGEN"]);
    const asked = await preview(userId, { max_eta_minutes: 120 });
    expect(asked.warnings.map((w) => w.code)).toEqual(["UNVERIFIED_ALLERGEN"]);
  });
});

describe("place_order refusals (plan 2.6 steps 1-3)", () => {
  async function previewed(o: UserOptions = {}, dish: string = DISH.dosa, quantity = 1) {
    const userId = await newUser(o);
    await add(userId, { dish_id: dish, quantity });
    const p = await preview(userId);
    return { userId, p };
  }

  it("INVALID_INPUT without an id", async () => {
    const userId = await newUser();
    await expect(place(userId, { confirmation_id: "" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(place(userId, {} as PlaceInput)).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });

  it("CONFIRMATION_NOT_FOUND for an unknown id", async () => {
    const userId = await newUser();
    await expect(place(userId, { confirmation_id: "cnf_doesnotexist" })).rejects.toMatchObject({
      code: "CONFIRMATION_NOT_FOUND",
      nextStep: expect.stringMatching(/only after they say yes/),
    });
  });

  it("CONFIRMATION_NOT_FOUND for another user's id, which stays usable by its owner", async () => {
    const { userId, p } = await previewed();
    const other = await newUser();
    await expect(place(other, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "CONFIRMATION_NOT_FOUND" });
    expect(await orderCount(other)).toBe(0);
    expect((await place(userId, { confirmation_id: p.confirmation_id })).status).toBe("PLACED");
  });

  it("CONFIRMATION_EXPIRED after 10 minutes (database clock)", async () => {
    const { userId, p } = await previewed();
    await db.query(`UPDATE confirmations SET expires_at = now() - interval '1 second' WHERE id = $1`, [p.confirmation_id]);
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });
    expect(await orderCount(userId)).toBe(0);
  });

  it("CONFIRMATION_ALREADY_USED: the second call names the first order and places nothing", async () => {
    const { userId, p } = await previewed();
    const first = await place(userId, { confirmation_id: p.confirmation_id });
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({
      code: "CONFIRMATION_ALREADY_USED",
      details: { order_id: first.order_id },
    });
    expect(await orderCount(userId)).toBe(1);
  });

  it("CART_CHANGED when a dish is added after the preview", async () => {
    const { userId, p } = await previewed();
    await add(userId, { dish_id: DISH.idli });
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "CART_CHANGED" });
  });

  it("CART_CHANGED when the quantity changes, even back to the same cart", async () => {
    const { userId, p } = await previewed();
    await add(userId, { dish_id: DISH.dosa, quantity: 2, mode: "set" });
    await add(userId, { dish_id: DISH.dosa, quantity: 1, mode: "set" });
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "CART_CHANGED" });
  });

  it("CART_CHANGED after the cart is cleared", async () => {
    const { userId, p } = await previewed();
    await clearCart({ db, userId });
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "CART_CHANGED" });
  });

  it("CART_CHANGED when a price changed after the preview", async () => {
    const { userId, p } = await previewed();
    await db.query(`UPDATE dishes SET price = price + 1 WHERE id = $1`, [DISH.dosa]);
    try {
      await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "CART_CHANGED" });
    } finally {
      await db.query(`UPDATE dishes SET price = price - 1 WHERE id = $1`, [DISH.dosa]);
    }
  });

  it("RESTAURANT_CLOSED when it closes between preview and place", async () => {
    const { userId, p } = await previewed();
    await withClosed("R001", async () => {
      await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
    });
    expect((await confirmationRow(p.confirmation_id)).used_at).toBeNull();
  });
});

describe("place_order re-checks the current profile (L15)", () => {
  it("ALLERGEN_CONFLICT when an allergen was added to the profile after the preview", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.upma });
    const p = await preview(userId);
    await db.query(`UPDATE users SET allergens = '{tree_nut}' WHERE id = $1`, [userId]);
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "ALLERGEN_CONFLICT" });
    expect(await orderCount(userId)).toBe(0);
  });

  it("DIET_CONFLICT when the diet became stricter after the preview", async () => {
    const userId = await newUser({ diet: "nonveg" });
    await add(userId, { dish_id: DISH.chicken });
    const p = await preview(userId);
    await db.query(`UPDATE users SET diet = 'eggetarian' WHERE id = $1`, [userId]);
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "DIET_CONFLICT" });
  });

  it("OTHER_CITY when the profile city changed after the preview", async () => {
    const userId = await newUser({ city: "Bengaluru" });
    await add(userId, { dish_id: DISH.dosa });
    const p = await preview(userId);
    await db.query(`UPDATE users SET city = 'Mumbai' WHERE id = $1`, [userId]);
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "OTHER_CITY" });
  });

  it("SECOND_CONFIRMATION_REQUIRED when the budget was lowered after the preview", async () => {
    const userId = await newUser({ budget: 2000 });
    await add(userId, { dish_id: DISH.dosa });
    const p = await preview(userId);
    expect(p.needs_second_confirmation).toBe(false);
    await db.query(`UPDATE users SET budget_inr = 300 WHERE id = $1`, [userId]);
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({
      code: "SECOND_CONFIRMATION_REQUIRED",
      details: { total: 390, limit_inr: 300 },
    });
  });
});

describe("second confirmation (plan 2.6 step 4)", () => {
  // 6 × ₹343 = ₹2,058 food + ₹103 GST + ₹30 = ₹2,191, above ₹2,000.
  async function bigPreview(budget = 2000) {
    const userId = await newUser({ budget });
    await add(userId, { dish_id: DISH.dosa, quantity: 6 });
    const p = await preview(userId);
    return { userId, p };
  }

  it("the full sequence: refuse, refuse on a wrong amount, then succeed with the exact total", async () => {
    const { userId, p } = await bigPreview();
    expect(p).toMatchObject({ needs_second_confirmation: true, limit_inr: 2000, breakdown: { total: 2191 } });
    expect(p.next_step).toMatch(/place_order will refuse once and ask for a second explicit confirmation/);
    const id = p.confirmation_id;

    // 1. The first call refuses; the refusal is committed and the id is not used up.
    await expect(place(userId, { confirmation_id: id })).rejects.toMatchObject({
      code: "SECOND_CONFIRMATION_REQUIRED",
      details: { total: 2191, limit_inr: 2000 },
      nextStep: expect.stringMatching(/Ask the user to confirm ₹2191 again explicitly\. Only if the user says yes, .* confirm_total_inr: 2191\. Never answer for the user\./),
    });
    const prompted = await confirmationRow(id);
    expect(prompted.second_prompted_at).toBeInstanceOf(Date);
    expect(prompted.used_at).toBeNull();

    // 2. A wrong amount is refused.
    await expect(place(userId, { confirmation_id: id, confirm_total_inr: 2000 })).rejects.toMatchObject({
      code: "SECOND_CONFIRMATION_MISMATCH",
    });
    // 3. Without the amount it still refuses.
    await expect(place(userId, { confirmation_id: id })).rejects.toMatchObject({ code: "SECOND_CONFIRMATION_REQUIRED" });
    expect(await orderCount(userId)).toBe(0);

    // 4. The exact total succeeds.
    const order = await place(userId, { confirmation_id: id, confirm_total_inr: 2191 });
    expect(order.breakdown.total).toBe(2191);
    expect(await orderCount(userId)).toBe(1);
  });

  it("the first call refuses even if it already carries the right total", async () => {
    const { userId, p } = await bigPreview();
    await expect(place(userId, { confirmation_id: p.confirmation_id, confirm_total_inr: 2191 })).rejects.toMatchObject({
      code: "SECOND_CONFIRMATION_REQUIRED",
    });
    expect((await place(userId, { confirmation_id: p.confirmation_id, confirm_total_inr: 2191 })).status).toBe("PLACED");
  });

  it("raising the budget never removes the ₹2,000 check", async () => {
    const { userId, p } = await bigPreview(10_000);
    expect(p).toMatchObject({ needs_second_confirmation: true, limit_inr: 2000 });
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "SECOND_CONFIRMATION_REQUIRED" });
  });

  it("a budget below ₹2,000 is the limit", async () => {
    const userId = await newUser({ budget: 500 });
    await add(userId, { dish_id: DISH.dosa, quantity: 2 }); // ₹750
    const p = await preview(userId);
    expect(p).toMatchObject({ needs_second_confirmation: true, limit_inr: 500 });
  });

  it("a cart change after the prompt still needs a new preview", async () => {
    const { userId, p } = await bigPreview();
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "SECOND_CONFIRMATION_REQUIRED" });
    await add(userId, { dish_id: DISH.idli });
    await expect(place(userId, { confirmation_id: p.confirmation_id, confirm_total_inr: 2191 })).rejects.toMatchObject({
      code: "CART_CHANGED",
    });
  });
});

describe("an allergy or diet passed to preview_order", () => {
  const cartLimits = async (userId: string) =>
    (await db.query(`SELECT extra_allergens, extra_diet FROM carts WHERE user_id = $1`, [userId]))[0];

  it("refuses the cart, and the refusal does not undo the save", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.lemonRice });
    await expect(preview(userId, { avoid_allergens: ["peanuts"] })).rejects.toMatchObject({ code: "ALLERGEN_CONFLICT" });
    expect(await confirmationCount(userId)).toBe(0);
    // Later calls that say nothing still know the allergy.
    await expect(preview(userId)).rejects.toMatchObject({ code: "ALLERGEN_CONFLICT" });
    await expect(add(userId, { dish_id: DISH.lemonRice })).rejects.toMatchObject({ code: "ALLERGEN_CONFLICT" });
  });

  it("is saved even when another rule refuses the preview", async () => {
    const userId = await newUser();
    await expect(preview(userId, { avoid_allergens: ["soy"], diet: "veg" })).rejects.toMatchObject({ code: "CART_EMPTY" });
    expect(await cartLimits(userId)).toEqual({ extra_allergens: ["soy"], extra_diet: "veg" });
  });

  it("only adds allergens and only makes the diet stricter", async () => {
    const userId = await newUser({ diet: "eggetarian" });
    await add(userId, { dish_id: DISH.dosa, avoid_allergens: ["soy"], diet: "veg" });
    await preview(userId, { avoid_allergens: ["peanuts"], diet: "nonveg" });
    await preview(userId);
    expect(await cartLimits(userId)).toEqual({ extra_allergens: ["soy", "peanut"], extra_diet: "veg" });
  });

  it("stops an earlier confirmation id from being placed", async () => {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.lemonRice });
    const p = await preview(userId);
    await expect(preview(userId, { avoid_allergens: ["peanuts"] })).rejects.toMatchObject({ code: "ALLERGEN_CONFLICT" });
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "ALLERGEN_CONFLICT" });
  });
});

describe("the delivery address on the bill", () => {
  async function previewed() {
    const userId = await newUser();
    await add(userId, { dish_id: DISH.dosa });
    return { userId, p: await preview(userId) };
  }

  it("CART_CHANGED when the address changed after the preview; a new preview shows the new one", async () => {
    const { userId, p } = await previewed();
    await updateProfile(db, userId, { address_line: "7 Park Street" });
    await expect(place(userId, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({
      code: "CART_CHANGED",
      message: expect.stringContaining("address"),
      nextStep: expect.stringContaining("preview_order again"),
    });
    const again = await preview(userId);
    expect(again.delivery_address).toBe("7 Park Street");
    expect((await place(userId, { confirmation_id: again.confirmation_id })).delivery_address).toBe("7 Park Street");
  });

  it("saving the same address, or another field, keeps the preview valid", async () => {
    const { userId, p } = await previewed();
    await updateProfile(db, userId, { address_line: "12 MG Road", name: "Asha" });
    await updateProfile(db, userId, { name: "Asha R" });
    expect((await place(userId, { confirmation_id: p.confirmation_id })).status).toBe("PLACED");
  });
});
