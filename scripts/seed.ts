// Loads the restaurants and dishes from data/ with their original ids. Safe to run
// repeatedly: rows that already exist are left as they are.
// Usage: npm run db:seed (loads DATABASE_URL from .env.local).
import { createPgDb } from "../lib/db/client";
import { seedDataset } from "../lib/db/seed";
import { safeErrorMessage } from "../lib/db/safe-error";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const db = createPgDb(url);
  try {
    const result = await seedDataset(db);
    const [totals] = await db.query<{ restaurants: number; dishes: number }>(
      `SELECT (SELECT count(*) FROM restaurants) AS restaurants,
              (SELECT count(*) FROM dishes) AS dishes`,
    );
    console.log(
      `Inserted ${result.restaurantsInserted} restaurants and ${result.dishesInserted} dishes. ` +
        `Database now holds ${totals.restaurants} restaurants and ${totals.dishes} dishes.`,
    );
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error(`Seed failed: ${safeErrorMessage(err)}`);
  process.exit(1);
});
