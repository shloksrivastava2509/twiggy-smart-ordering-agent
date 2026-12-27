// "Your usual" (docs/plan.md section 2.8): the restaurant the user orders from
// most, and their favourite dishes there, from their last 10 orders. Cancelled
// orders are left out: a cancelled order is not something the user wants again.

import type { Queryable } from "@/lib/db/client";

/** How many recent orders count. */
export const USUAL_ORDERS_CONSIDERED = 10;
/** How many favourite dishes are listed. */
export const USUAL_MAX_DISHES = 3;

export type Usual = {
  restaurant: { id: string; name: string; cuisine: string };
  /** How many of the recent orders were from this restaurant. */
  orders: number;
  /** Most-ordered first. `times` is how many orders included the dish. */
  dishes: Array<{ dish_id: string; name: string; times: number; usual_quantity: number }>;
};

/**
 * The usual, or null if the user has no orders that were not cancelled.
 * Ties go to the more recent: the restaurant or dish ordered last wins.
 */
export async function getUsual(q: Queryable, userId: string): Promise<Usual | null> {
  const recent = `SELECT id, restaurant_id, placed_at FROM orders
                  WHERE user_id = $1 AND cancelled_at IS NULL
                  ORDER BY placed_at DESC LIMIT ${USUAL_ORDERS_CONSIDERED}`;

  const [top] = await q.query<{ id: string; name: string; cuisine: string; orders: number }>(
    `WITH recent AS (${recent})
     SELECT r.id, r.name, r.cuisine, count(*)::int AS orders
     FROM recent JOIN restaurants r ON r.id = recent.restaurant_id
     GROUP BY r.id, r.name, r.cuisine
     ORDER BY count(*) DESC, max(recent.placed_at) DESC
     LIMIT 1`,
    [userId],
  );
  if (!top) return null;

  const dishes = await q.query<{ dish_id: string; name: string; times: number; usual_quantity: number }>(
    `WITH recent AS (${recent})
     SELECT oi.dish_id, max(oi.name) AS name, count(*)::int AS times,
            round(avg(oi.quantity))::int AS usual_quantity
     FROM recent JOIN order_items oi ON oi.order_id = recent.id
     WHERE recent.restaurant_id = $2
     GROUP BY oi.dish_id
     ORDER BY count(*) DESC, max(recent.placed_at) DESC, oi.dish_id
     LIMIT ${USUAL_MAX_DISHES}`,
    [userId, top.id],
  );

  return { restaurant: { id: top.id, name: top.name, cuisine: top.cuisine }, orders: top.orders, dishes };
}
