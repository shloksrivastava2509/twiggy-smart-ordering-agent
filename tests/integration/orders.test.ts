import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addToCart } from "@/lib/domain/cart";
import { placeOrder, previewOrder } from "@/lib/domain/checkout";
import { cancelOrder, trackOrder } from "@/lib/domain/orders";
import { createTestDb, type TestDb } from "../helpers/db";
import { ageOrder, createUser, DISH } from "./fixtures";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
}, 60_000);

afterAll(async () => {
  await db.close();
});

/** A new user with one placed order of D0001. */
async function placedOrder() {
  const userId = await createUser(db);
  const ctx = { db, userId };
  await addToCart(ctx, { dish_id: DISH.dosa, quantity: 2 });
  const p = await previewOrder(ctx);
  const order = await placeOrder(ctx, { confirmation_id: p.confirmation_id });
  return { userId, ctx, orderId: order.order_id };
}

describe("track_order", () => {
  it("tracks the latest order by default", async () => {
    const { ctx, orderId } = await placedOrder();
    const t = await trackOrder(ctx);
    expect(t).toMatchObject({
      order_id: orderId,
      status: "PLACED",
      can_cancel: true,
      restaurant: { id: "R001" },
      items: [{ dish_id: "D0001", quantity: 2, unit_price: 343, line_total: 686 }],
      breakdown: { subtotal: 686, gst: 34, delivery_fee: 30, total: 750 },
      payment_method: "COD",
      delivery_address: "12 MG Road",
    });
    expect(t.timeline.map((s) => [s.status, s.reached])).toEqual([
      ["PLACED", true],
      ["ACCEPTED", false],
      ["PREPARING", false],
      ["OUT_FOR_DELIVERY", false],
      ["DELIVERED", false],
    ]);
    expect(t.cancel_deadline.getTime() - t.placed_at.getTime()).toBe(75_000);
    expect(t.next_step).toMatch(/can be cancelled with cancel_order until/);
  });

  it.each([
    [21, "ACCEPTED", true],
    [76, "PREPARING", false],
    [131, "OUT_FOR_DELIVERY", false],
    [181, "DELIVERED", false],
  ])("%i s after placing (database clock) the status is %s", async (seconds, status, cancellable) => {
    const { ctx, orderId } = await placedOrder();
    await ageOrder(db, orderId, seconds);
    const t = await trackOrder(ctx, { order_id: orderId });
    expect(t.status).toBe(status);
    expect(t.can_cancel).toBe(cancellable);
  });

  it("NO_ORDERS for a user without orders", async () => {
    const userId = await createUser(db);
    await expect(trackOrder({ db, userId })).rejects.toMatchObject({ code: "NO_ORDERS" });
  });

  it("ORDER_NOT_FOUND for an unknown id and for another user's order", async () => {
    const { orderId } = await placedOrder();
    const other = await createUser(db);
    await expect(trackOrder({ db, userId: other }, { order_id: "ord_nope" })).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
    await expect(trackOrder({ db, userId: other }, { order_id: orderId })).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
  });

  it("INVALID_INPUT for an empty order id", async () => {
    const { ctx } = await placedOrder();
    await expect(trackOrder(ctx, { order_id: "" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
});

describe("cancel_order", () => {
  it("cancels before PREPARING and records the reason", async () => {
    const { ctx, orderId } = await placedOrder();
    const result = await cancelOrder(ctx, { order_id: orderId, reason: "changed my mind" });
    expect(result).toMatchObject({ order_id: orderId, status: "CANCELLED" });
    const t = await trackOrder(ctx, { order_id: orderId });
    expect(t.status).toBe("CANCELLED");
    expect(t.can_cancel).toBe(false);
    expect(t.timeline.at(-1)).toMatchObject({ status: "CANCELLED", reached: true });
    const [row] = await db.query<{ cancel_reason: string }>(`SELECT cancel_reason FROM orders WHERE id = $1`, [orderId]);
    expect(row.cancel_reason).toBe("changed my mind");
  });

  it("allows cancelling at 74 s (ACCEPTED)", async () => {
    const { ctx, orderId } = await placedOrder();
    await ageOrder(db, orderId, 74);
    expect((await cancelOrder(ctx, { order_id: orderId })).status).toBe("CANCELLED");
  });

  it("CANNOT_CANCEL from 75 s (PREPARING), with the current status", async () => {
    const { ctx, orderId } = await placedOrder();
    await ageOrder(db, orderId, 75);
    await expect(cancelOrder(ctx, { order_id: orderId })).rejects.toMatchObject({
      code: "CANNOT_CANCEL",
      details: { status: "PREPARING" },
    });
    await ageOrder(db, orderId, 200);
    await expect(cancelOrder(ctx, { order_id: orderId })).rejects.toMatchObject({
      code: "CANNOT_CANCEL",
      details: { status: "DELIVERED" },
    });
  });

  it("ALREADY_CANCELLED on a second cancel", async () => {
    const { ctx, orderId } = await placedOrder();
    await cancelOrder(ctx, { order_id: orderId });
    await expect(cancelOrder(ctx, { order_id: orderId })).rejects.toMatchObject({ code: "ALREADY_CANCELLED" });
  });

  it("ORDER_NOT_FOUND for another user's order, which stays active", async () => {
    const { ctx, orderId } = await placedOrder();
    const other = await createUser(db);
    await expect(cancelOrder({ db, userId: other }, { order_id: orderId })).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
    await expect(cancelOrder({ db, userId: other }, { order_id: "ord_nope" })).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
    expect((await trackOrder(ctx, { order_id: orderId })).status).toBe("PLACED");
  });
});
