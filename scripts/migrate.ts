// Creates every table and index in lib/db/schema.sql. Safe to run repeatedly.
// Usage: npm run db:migrate (loads DATABASE_URL from .env.local).
import { createPgDb } from "../lib/db/client";
import { readSchema } from "../lib/db/schema";
import { safeErrorMessage } from "../lib/db/safe-error";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const db = createPgDb(url);
  try {
    // A query without parameters goes over pg's simple protocol, which accepts several
    // statements and runs them as one implicit transaction: all tables or none.
    await db.query(readSchema());
    const tables = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' ORDER BY table_name`,
    );
    console.log(`Schema applied. Tables: ${tables.map((t) => t.table_name).join(", ")}`);
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error(`Migration failed: ${safeErrorMessage(err)}`);
  process.exit(1);
});
