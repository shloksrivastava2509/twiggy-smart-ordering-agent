import { PGlite } from "@electric-sql/pglite";
import { INT8_OID, NUMERIC_OID, type Db, type Queryable, type Row } from "@/lib/db/client";
import { readSchema } from "@/lib/db/schema";
import { seedDataset } from "@/lib/db/seed";

export type TestDb = Db & { close(): Promise<void> };

/** Wraps a PGlite instance (or an open PGlite transaction) as a Queryable. */
function wrap(pg: Pick<PGlite, "query">): Queryable {
  return {
    async query<T extends Row = Row>(text: string, params?: unknown[]) {
      const result = await pg.query<T>(text, params);
      return result.rows;
    },
  };
}

/** Same Db interface as lib/db/client.ts, on an in-memory Postgres. */
export function createPgliteDb(pg: PGlite): TestDb {
  return {
    ...wrap(pg),
    // PGlite's transaction() commits when fn resolves and rolls back when it throws.
    tx: (fn) => pg.transaction((t) => fn(wrap(t))),
    close: () => pg.close(),
  };
}

/** A fresh in-memory database with the real schema and the full seed. Close it after use. */
export async function createTestDb(): Promise<TestDb> {
  // Same JavaScript types as the pg client: bigint and numeric come back as numbers.
  const pg = new PGlite({ parsers: { [INT8_OID]: Number, [NUMERIC_OID]: Number } });
  // exec, not query: the schema file holds many statements, and PGlite's query
  // (the extended protocol) accepts only one.
  await pg.exec(readSchema());
  const db = createPgliteDb(pg);
  await seedDataset(db);
  return db;
}
