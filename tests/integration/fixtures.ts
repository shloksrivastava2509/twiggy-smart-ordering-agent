// Shared setup for the cart, checkout and orders tests. Users are inserted with SQL
// because the users module belongs to another task.
import type { Diet } from "@/lib/domain/diet";
import type { TestDb } from "../helpers/db";

export type UserOptions = {
  diet?: Diet;
  city?: string;
  allergens?: string[];
  otherAllergens?: string[];
  budget?: number;
  etaCap?: number | null;
  address?: string | null;
};

export async function createUser(db: TestDb, o: UserOptions = {}): Promise<string> {
  const [user] = await db.query<{ id: string }>(
    `INSERT INTO users (diet, city, allergens, other_allergens, budget_inr, eta_cap_minutes, address_line)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      o.diet ?? "nonveg",
      o.city ?? "Bengaluru",
      o.allergens ?? [],
      o.otherAllergens ?? [],
      o.budget ?? 2000,
      o.etaCap ?? null,
      o.address ?? "12 MG Road",
    ],
  );
  await db.query(`INSERT INTO carts (user_id) VALUES ($1)`, [user.id]);
  return user.id;
}

/** Dishes used in the tests, with facts from data/dishes.json. */
export const DISH = {
  /** R001 Bengaluru, open. Mysore Masala Dosa, veg, no allergens, ₹343 (₹390 all-in). */
  dosa: "D0001",
  /** R001. Chettinad Chicken, nonveg, ₹286. */
  chicken: "D0002",
  /** R001. Rava Upma, veg, gluten and tree nut, ₹343. */
  upma: "D0003",
  /** R001. Idli Sambar, veg, Jain-friendly, no allergens, ₹286. */
  idli: "D0005",
  /** R001. Lemon Rice (Regular), veg, peanut, ₹228. */
  lemonRice: "D0010",
  /** R019 Bengaluru Chinese, open. Veg Hakka Noodles, gluten and soy, ₹286. */
  noodles: "D0451",
  /** R019. Egg Fried Rice (Large), egg, ₹286. */
  eggRice: "D0464",
  /** R013 Bengaluru, closed. Dabeli. */
  closedDabeli: "D0301",
  /** R002 Mumbai, open. Medu Vada, veg, ₹341. */
  mumbaiVada: "D0027",
  /** R015 Delhi Seafood, open. Veg Thali (Coastal), veg, dairy. */
  seafoodThali: "D0351",
} as const;

/** Moves an order's placed_at into the past, to test the status schedule with the database clock. */
export async function ageOrder(db: TestDb, orderId: string, seconds: number): Promise<void> {
  await db.query(`UPDATE orders SET placed_at = now() - make_interval(secs => $2) WHERE id = $1`, [orderId, seconds]);
}
