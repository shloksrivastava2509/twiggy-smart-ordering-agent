// "Your usual" (lib/domain/usual.ts) on the real schema, with orders placed the
// normal way (cart, preview, place).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addToCart } from "@/lib/domain/cart";
import { placeOrder, previewOrder } from "@/lib/domain/checkout";
import { cancelOrder } from "@/lib/domain/orders";
import { getUsual } from "@/lib/domain/usual";
import { createTestDb, type TestDb } from "../helpers/db";
import { ageOrder, createUser, DISH } from "./fixtures";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
}, 60_000);

afterAll(async () => {
  await db.close();
});

type Line = [dishId: string, quantity: number];

/** Places one order of `lines` and dates it `minutesAgo` minutes back, so the order of orders is exact. */
async function order(userId: string, lines: Line[], minutesAgo: number, cancel = false): Promise<string> {
  const ctx = { db, userId };
  for (const [dishId, quantity] of lines) await addToCart(ctx, { dish_id: dishId, quantity });
  const preview = await previewOrder(ctx);
  const placed = await placeOrder(ctx, { confirmation_id: preview.confirmation_id });
  if (cancel) await cancelOrder(ctx, { order_id: placed.order_id });
  await ageOrder(db, placed.order_id, minutesAgo * 60);
  return placed.order_id;
}

/** R001 dishes and R019 dishes, all fine for a nonveg user with no allergens. */
const R001: Line[] = [[DISH.dosa, 1]];
const R019: Line[] = [[DISH.noodles, 1]];

describe("getUsual", () => {
  it("is null for a user with no orders", async () => {
    expect(await getUsual(db, await createUser(db))).toBeNull();
  });

  it("is null when every order was cancelled", async () => {
    const userId = await createUser(db);
    await order(userId, R001, 5, true);
    expect(await getUsual(db, userId)).toBeNull();
  });

  it("picks the restaurant ordered from most, and its dishes by how often they were ordered", async () => {
    const userId = await createUser(db);
    await order(userId, [[DISH.dosa, 2], [DISH.idli, 1]], 30);
    await order(userId, [[DISH.dosa, 1]], 20);
    await order(userId, R019, 10);

    expect(await getUsual(db, userId)).toEqual({
      restaurant: { id: "R001", name: expect.any(String), cuisine: "South Indian" },
      orders: 2,
      dishes: [
        { dish_id: DISH.dosa, name: "Mysore Masala Dosa", times: 2, usual_quantity: 2 },
        { dish_id: DISH.idli, name: expect.any(String), times: 1, usual_quantity: 1 },
      ],
    });
  });

  it("leaves out cancelled orders", async () => {
    const userId = await createUser(db);
    await order(userId, R001, 40);
    await order(userId, R019, 30, true);
    await order(userId, R019, 20, true);
    expect((await getUsual(db, userId))?.restaurant.id).toBe("R001");
  });

  it("counts only the last 10 orders", async () => {
    const userId = await createUser(db);
    // Over all 15 orders R001 leads 9 to 6; in the last 10, R019 leads 6 to 4.
    for (let i = 0; i < 5; i += 1) await order(userId, R001, 100 + i);
    for (let i = 0; i < 4; i += 1) await order(userId, R001, 50 + i);
    for (let i = 0; i < 6; i += 1) await order(userId, R019, 10 + i);
    expect(await getUsual(db, userId)).toMatchObject({ restaurant: { id: "R019" }, orders: 6 });
  });

  it("breaks a tie by the most recent order", async () => {
    const userId = await createUser(db);
    await order(userId, R019, 30);
    await order(userId, R001, 20);
    await order(userId, R019, 15);
    await order(userId, R001, 10);
    expect((await getUsual(db, userId))?.restaurant.id).toBe("R001");
  });

  it("lists at most 3 dishes", async () => {
    const userId = await createUser(db);
    await order(userId, [[DISH.dosa, 1], [DISH.idli, 1], [DISH.upma, 1], [DISH.chicken, 1]], 10);
    expect((await getUsual(db, userId))?.dishes).toHaveLength(3);
  });

  it("only reads the user's own orders", async () => {
    const other = await createUser(db);
    await order(other, R001, 5);
    expect(await getUsual(db, await createUser(db))).toBeNull();
  });
});
