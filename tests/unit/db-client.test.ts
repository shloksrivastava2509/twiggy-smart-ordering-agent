import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPgDb } from "@/lib/db/client";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createPgDb", () => {
  it("gives up on a new connection after 5 seconds", async () => {
    // Watches the pool being built; no connection is opened until a query runs.
    const Pool = vi.spyOn(pg, "Pool");
    const db = createPgDb("postgres://user:pass@127.0.0.1:1/none");
    expect(Pool).toHaveBeenCalledWith(expect.objectContaining({ connectionTimeoutMillis: 5000 }));
    await db.end();
  });

  /** A pool connection that answers every statement, or fails each one. */
  function fakeClient(error?: Error) {
    const query = vi.fn(async () => {
      if (error) throw error;
      return { rows: [{ ok: 1 }] };
    });
    return { query, release: vi.fn() };
  }

  /** A Db whose pool gives these connections in turn; an Error means one could not be opened. */
  function dbWith(...results: Array<Error | ReturnType<typeof fakeClient>>) {
    const Pool = vi.spyOn(pg, "Pool");
    const db = createPgDb("postgres://user:pass@127.0.0.1:1/none");
    const pool = Pool.mock.results[0].value as pg.Pool;
    const connect = vi.spyOn(pool, "connect") as unknown as ReturnType<typeof vi.fn>;
    for (const result of results) {
      connect.mockImplementationOnce(async () => {
        if (result instanceof Error) throw result;
        return result;
      });
    }
    return { db, connect };
  }

  const slow = new Error("Connection terminated due to connection timeout");

  it("tries once more if a connection cannot be opened, for a query and a transaction", async () => {
    const client = fakeClient();
    const { db, connect } = dbWith(slow, client, slow, client);
    await expect(db.query("SELECT 1")).resolves.toEqual([{ ok: 1 }]);
    await expect(db.tx(async () => "done")).resolves.toBe("done");
    expect(connect).toHaveBeenCalledTimes(4);
    await db.end();
  });

  it("gives up after the second failure", async () => {
    const { db, connect } = dbWith(slow, slow);
    await expect(db.query("SELECT 1")).rejects.toThrow("connection timeout");
    expect(connect).toHaveBeenCalledTimes(2);
    await db.end();
  });

  it("never repeats a statement that failed, and closes its connection", async () => {
    const client = fakeClient(new Error("connection lost"));
    const { db } = dbWith(client);
    await expect(db.query("INSERT ...")).rejects.toThrow("connection lost");
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.release).toHaveBeenCalledWith(true);
    await db.end();
  });
});
