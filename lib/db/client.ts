import pg from "pg";
import { attachDatabasePool } from "@vercel/functions";

export type Row = Record<string, unknown>;

/** Anything that can run one SQL statement with $1, $2 ... parameters and return its rows. */
export interface Queryable {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
}

/**
 * The database as the rest of the app sees it. `tx` runs `fn` inside one transaction
 * on one connection: it commits if `fn` resolves and rolls back if it throws.
 * Inside `fn`, use only the `q` it is given. A query on the outer `db` would run on
 * another connection, outside the transaction (on PGlite it would wait forever).
 */
export interface Db extends Queryable {
  tx<R>(fn: (q: Queryable) => Promise<R>): Promise<R>;
}

// pg returns bigint (count(*), sum of int) and numeric (avg) as strings, to avoid
// losing precision. Our values are small counts and rupee sums, so numbers are safe,
// and PGlite is configured the same way (tests/helpers/db.ts).
export const INT8_OID = 20;
export const NUMERIC_OID = 1700;
pg.types.setTypeParser(INT8_OID, Number);
pg.types.setTypeParser(NUMERIC_OID, Number);

function wrapClient(client: pg.PoolClient): Queryable {
  return {
    async query<T extends Row = Row>(text: string, params?: unknown[]) {
      const result = await client.query<T>(text, params);
      return result.rows;
    },
  };
}

/**
 * A connection from the pool. If opening one fails (a slow or dropped network), it is
 * tried once more. That is always safe: no statement has been sent yet, so nothing can
 * run twice. A statement that fails is never repeated.
 */
async function connect(pool: pg.Pool): Promise<pg.PoolClient> {
  try {
    return await pool.connect();
  } catch {
    return pool.connect();
  }
}

export type PgDb = Db & { end(): Promise<void> };

/**
 * A Db backed by a pg Pool. Each `query` borrows any free connection, so no session
 * state (SET, temp tables, advisory locks) may be relied on outside `tx`: Neon's
 * pooled URL hands out a server connection per transaction.
 */
export function createPgDb(connectionString: string): PgDb {
  // Give up on a new connection after 5 s (connect() above tries twice), so a stuck database fails the request
  // instead of hanging it. (No server statement_timeout here: pg sends it as a
  // startup parameter, which Neon's pooled connection may refuse.)
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });
  // Without a listener, an idle connection dropped by the server would crash the process.
  pool.on("error", (err) => console.error("Idle database connection error:", err.message));
  // On Vercel, keeps the function alive until idle connections are closed (pg's default
  // idle timeout is 10 s), so they are not leaked when the instance is suspended.
  // Outside Vercel it has no effect.
  attachDatabasePool(pool);

  return {
    async query<T extends Row = Row>(text: string, params?: unknown[]) {
      const client = await connect(pool);
      let failed = true;
      try {
        const rows = await wrapClient(client).query<T>(text, params);
        failed = false;
        return rows;
      } finally {
        client.release(failed); // after an error the connection is closed, not reused
      }
    },

    async tx<R>(fn: (q: Queryable) => Promise<R>): Promise<R> {
      const client = await connect(pool);
      let broken = false;
      try {
        await client.query("BEGIN");
        const result = await fn(wrapClient(client));
        await client.query("COMMIT");
        return result;
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // The connection is unusable; tell the pool to close it rather than reuse it.
          broken = true;
        }
        throw err;
      } finally {
        client.release(broken);
      }
    },

    end: () => pool.end(),
  };
}

let shared: PgDb | undefined;

/** The app's database: one pool per server instance, created on first use. */
export function getDb(): Db {
  if (!shared) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    shared = createPgDb(url);
  }
  return shared;
}

