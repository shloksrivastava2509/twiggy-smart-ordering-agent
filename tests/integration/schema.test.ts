import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readSchema } from "@/lib/db/schema";
import { seedDataset } from "@/lib/db/seed";
import { createTestDb, type TestDb } from "../helpers/db";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

// Postgres error codes.
const UNIQUE_VIOLATION = "23505";
const CHECK_VIOLATION = "23514";

async function createUser(): Promise<string> {
  const [user] = await db.query<{ id: string }>(
    `INSERT INTO users (diet, city) VALUES ('veg', 'Bengaluru') RETURNING id`,
  );
  await db.query(`INSERT INTO carts (user_id) VALUES ($1)`, [user.id]);
  return user.id;
}

async function createConfirmation(userId: string, id: string): Promise<void> {
  await db.query(
    `INSERT INTO confirmations
       (id, user_id, cart_version, restaurant_id, items, subtotal, gst, delivery_fee, total,
        eta_minutes, limit_inr, expires_at)
     VALUES ($1, $2, 1, 'R001', '[]', 343, 17, 30, 390, 25, 2000, now() + interval '10 minutes')`,
    [id, userId],
  );
}

function insertOrder(userId: string, orderId: string, confirmationId: string, payment = "COD") {
  return db.query(
    `INSERT INTO orders
       (id, user_id, restaurant_id, confirmation_id, subtotal, gst, delivery_fee, total,
        payment_method, eta_minutes)
     VALUES ($1, $2, 'R001', $3, 343, 17, 30, 390, $4, 25)`,
    [orderId, userId, confirmationId, payment],
  );
}

describe("seed", () => {
  it("loads 120 restaurants and 3,000 dishes, 25 per restaurant", async () => {
    const [counts] = await db.query<{ restaurants: number; dishes: number; min: number; max: number }>(
      `SELECT (SELECT count(*) FROM restaurants) AS restaurants,
              (SELECT count(*) FROM dishes) AS dishes,
              (SELECT min(n) FROM (SELECT count(*) AS n FROM dishes GROUP BY restaurant_id) s) AS min,
              (SELECT max(n) FROM (SELECT count(*) AS n FROM dishes GROUP BY restaurant_id) s) AS max`,
    );
    expect(counts).toEqual({ restaurants: 120, dishes: 3000, min: 25, max: 25 });
  });

  it("keeps the original ids and field values", async () => {
    const [r001] = await db.query(`SELECT * FROM restaurants WHERE id = 'R001'`);
    expect(r001).toMatchObject({
      id: "R001",
      name: "Chaat Hub 1",
      city: "Bengaluru",
      cuisine: "South Indian",
      lat: 13.04221,
      is_open: true,
      price_band: 2,
    });

    const [d0001] = await db.query(`SELECT * FROM dishes WHERE id = 'D0001'`);
    expect(d0001).toEqual({
      id: "D0001",
      restaurant_id: "R001",
      name: "Mysore Masala Dosa",
      veg_type: "veg",
      jain_friendly: false,
      spice_level: 4,
      allergens: [],
      price: 343,
      prep_minutes: 10,
      rating: 4.1,
    });

    const [d0003] = await db.query<{ allergens: string[] }>(`SELECT allergens FROM dishes WHERE id = 'D0003'`);
    expect(d0003.allergens).toEqual(["gluten", "tree_nut"]);

    const [last] = await db.query(`SELECT max(id) AS r, (SELECT max(id) FROM dishes) AS d FROM restaurants`);
    expect(last).toEqual({ r: "R120", d: "D3000" });
  });

  it("returns counts as numbers and timestamps as Dates", async () => {
    const userId = await createUser();
    const [row] = await db.query(
      `SELECT count(*) AS n, avg(price) AS avg_price, (SELECT created_at FROM users WHERE id = $1) AS created_at
       FROM dishes`,
      [userId],
    );
    expect(typeof row.n).toBe("number");
    expect(typeof row.avg_price).toBe("number");
    expect(row.created_at).toBeInstanceOf(Date);
  });

  it("running the seed and the schema again changes nothing", async () => {
    const before = await db.query(`SELECT count(*) AS n, sum(price) AS total FROM dishes`);
    expect(await seedDataset(db)).toEqual({ restaurantsInserted: 0, dishesInserted: 0 });
    const after = await db.query(`SELECT count(*) AS n, sum(price) AS total FROM dishes`);
    expect(after).toEqual(before);
  });
});

describe("schema", () => {
  it("can be applied again without error", async () => {
    const pg = new PGlite();
    try {
      await pg.exec(readSchema());
      await expect(pg.exec(readSchema())).resolves.toBeDefined();
    } finally {
      await pg.close();
    }
  });

  it("accepts spice level 0 and rejects values outside 0 to 5", async () => {
    const [zero] = await db.query<{ n: number }>(`SELECT count(*) AS n FROM dishes WHERE spice_level = 0`);
    expect(zero.n).toBeGreaterThan(0);

    const insertDish = (id: string, spice: number) =>
      db.query(
        `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, price, prep_minutes, rating)
         VALUES ($1, 'R001', 'Test dish', 'veg', true, $2, 100, 10, 4.0)`,
        [id, spice],
      );
    await expect(insertDish("DT001", 0)).resolves.toBeDefined();
    await expect(insertDish("DT002", 6)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(insertDish("DT003", -1)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await db.query(`DELETE FROM dishes WHERE id LIKE 'DT%'`);
  });

  it("allows only one order per confirmation id", async () => {
    const userId = await createUser();
    await createConfirmation(userId, "cnf_unique_test");
    await insertOrder(userId, "ord_unique_1", "cnf_unique_test");
    await expect(insertOrder(userId, "ord_unique_2", "cnf_unique_test")).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
  });

  it("allows only cash on delivery", async () => {
    const userId = await createUser();
    await createConfirmation(userId, "cnf_payment_test");
    await expect(insertOrder(userId, "ord_card", "cnf_payment_test", "CARD")).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
  });

  it("keeps cart and order quantities between 1 and 20", async () => {
    const userId = await createUser();
    const addItem = (dishId: string, quantity: number) =>
      db.query(`INSERT INTO cart_items (user_id, dish_id, quantity) VALUES ($1, $2, $3)`, [userId, dishId, quantity]);
    await expect(addItem("D0001", 0)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(addItem("D0001", 21)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(addItem("D0001", 20)).resolves.toBeDefined();
    await expect(addItem("D0001", 1)).rejects.toMatchObject({ code: UNIQUE_VIOLATION });

    await createConfirmation(userId, "cnf_qty_test");
    await insertOrder(userId, "ord_qty", "cnf_qty_test");
    const addOrderItem = (quantity: number) =>
      db.query(
        `INSERT INTO order_items (order_id, dish_id, name, quantity, unit_price)
         VALUES ('ord_qty', 'D0001', 'Mysore Masala Dosa', $1, 343)`,
        [quantity],
      );
    await expect(addOrderItem(0)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(addOrderItem(21)).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it("stores chat-stated allergens and diet on the cart, with the diet checked", async () => {
    const userId = await createUser();
    const [cart] = await db.query(`SELECT extra_allergens, extra_diet, version FROM carts WHERE user_id = $1`, [userId]);
    expect(cart).toEqual({ extra_allergens: [], extra_diet: null, version: 0 });
    await expect(
      db.query(`UPDATE carts SET extra_diet = 'vegan' WHERE user_id = $1`, [userId]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe("tx", () => {
  it("commits and returns the callback's result", async () => {
    const id = await db.tx(async (q) => {
      const [user] = await q.query<{ id: string }>(
        `INSERT INTO users (diet, city) VALUES ('jain', 'Pune') RETURNING id`,
      );
      return user.id;
    });
    const rows = await db.query(`SELECT 1 FROM users WHERE id = $1`, [id]);
    expect(rows).toHaveLength(1);
  });

  it("rolls back every statement when the callback throws", async () => {
    let insertedId = "";
    await expect(
      db.tx(async (q) => {
        const [user] = await q.query<{ id: string }>(
          `INSERT INTO users (diet, city) VALUES ('veg', 'Delhi') RETURNING id`,
        );
        insertedId = user.id;
        await q.query(`INSERT INTO carts (user_id) VALUES ($1)`, [user.id]);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    expect(insertedId).not.toBe("");
    expect(await db.query(`SELECT 1 FROM users WHERE id = $1`, [insertedId])).toHaveLength(0);
    expect(await db.query(`SELECT 1 FROM carts WHERE user_id = $1`, [insertedId])).toHaveLength(0);
  });

  it("rolls back when a statement fails", async () => {
    let insertedId = "";
    await expect(
      db.tx(async (q) => {
        const [user] = await q.query<{ id: string }>(
          `INSERT INTO users (diet, city) VALUES ('veg', 'Mumbai') RETURNING id`,
        );
        insertedId = user.id;
        await q.query(`INSERT INTO users (diet, city) VALUES ('veg', 'Atlantis')`);
      }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    expect(await db.query(`SELECT 1 FROM users WHERE id = $1`, [insertedId])).toHaveLength(0);
  });
});
