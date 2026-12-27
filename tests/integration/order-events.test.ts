import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Db } from "@/lib/db/client";
import { createToken } from "@/lib/domain/auth";
import { addToCart } from "@/lib/domain/cart";
import { placeOrder, previewOrder } from "@/lib/domain/checkout";
import { cancelOrder } from "@/lib/domain/orders";
import { createTestDb, type TestDb } from "../helpers/db";
import { ageOrder, createUser, DISH } from "./fixtures";

// The route calls getDb(); here it returns the in-memory PGlite database.
const state = vi.hoisted(() => ({ db: undefined as Db | undefined }));
vi.mock(import("@/lib/db/client"), async (importOriginal) => ({
  ...(await importOriginal()),
  getDb: () => {
    if (!state.db) throw new Error("test database not ready");
    return state.db;
  },
}));

import { GET } from "@/app/api/orders/[id]/events/route";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
  state.db = db;
});

afterAll(async () => {
  await db.close();
});

afterEach(() => {
  state.db = db;
});

async function userWithSession(): Promise<{ userId: string; cookie: string }> {
  const userId = await createUser(db);
  return { userId, cookie: `twiggy_session=${await createToken(db, userId, "session")}` };
}

async function placeDosaOrder(userId: string): Promise<string> {
  const ctx = { db, userId };
  await addToCart(ctx, { dish_id: DISH.dosa });
  const preview = await previewOrder(ctx);
  return (await placeOrder(ctx, { confirmation_id: preview.confirmation_id })).order_id;
}

function open(orderId: string, cookie?: string, signal?: AbortSignal) {
  const req = new NextRequest(`http://localhost/api/orders/${orderId}/events`, {
    headers: cookie ? { cookie } : {},
    signal,
  });
  return GET(req, { params: Promise.resolve({ id: orderId }) });
}

/** Reads SSE events one at a time from a response body. */
function eventReader(res: Response) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  return {
    reader,
    /** The next status event's data, or null when the stream ends. Heartbeats and retry lines are skipped. */
    async next(): Promise<{ status: string; order_id: string } | null> {
      for (;;) {
        const end = buffer.indexOf("\n\n");
        if (end >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = block.split("\n").find((line) => line.startsWith("data: "));
          if (block.startsWith("event: status") && data) return JSON.parse(data.slice(6));
          continue;
        }
        const { value, done } = await reader.read();
        if (done) return null;
        buffer += decoder.decode(value, { stream: true });
      }
    },
  };
}

describe("GET /api/orders/[id]/events", () => {
  it("needs a session", async () => {
    const { userId } = await userWithSession();
    const orderId = await placeDosaOrder(userId);
    const res = await open(orderId);
    expect(res.status).toBe(401);
  });

  it("gives 404 for someone else's order and for an unknown one", async () => {
    const owner = await userWithSession();
    const other = await userWithSession();
    const orderId = await placeDosaOrder(owner.userId);
    const res = await open(orderId, other.cookie);
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("ORDER_NOT_FOUND");
    expect((await open("ord_nothere00", owner.cookie)).status).toBe(404);
  });

  it("sends the current status at once, then each change, and closes at DELIVERED", async () => {
    const { userId, cookie } = await userWithSession();
    const orderId = await placeDosaOrder(userId);
    await ageOrder(db, orderId, 179.4); // DELIVERED is due at 180 s

    const res = await open(orderId, cookie);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const events = eventReader(res);
    const first = await events.next();
    expect(first).toMatchObject({ order_id: orderId, status: "OUT_FOR_DELIVERY" });
    expect(typeof (first as unknown as { placed_at: unknown }).placed_at).toBe("string");
    expect(await events.next()).toMatchObject({ status: "DELIVERED" });
    expect(await events.next()).toBeNull();
  });

  it("sends CANCELLED and closes for a cancelled order", async () => {
    const { userId, cookie } = await userWithSession();
    const orderId = await placeDosaOrder(userId);
    await cancelOrder({ db, userId }, { order_id: orderId });
    const events = eventReader(await open(orderId, cookie));
    expect(await events.next()).toMatchObject({ status: "CANCELLED" });
    expect(await events.next()).toBeNull();
  });

  it("notices a cancellation within a few seconds", async () => {
    const { userId, cookie } = await userWithSession();
    const orderId = await placeDosaOrder(userId);
    const events = eventReader(await open(orderId, cookie));
    expect(await events.next()).toMatchObject({ status: "PLACED" });

    const cancelledAt = Date.now();
    await cancelOrder({ db, userId }, { order_id: orderId });
    expect(await events.next()).toMatchObject({ status: "CANCELLED" });
    expect(Date.now() - cancelledAt).toBeLessThan(3500);
    expect(await events.next()).toBeNull();
  }, 10_000);

  it("stops checking once the client disconnects", async () => {
    const { userId, cookie } = await userWithSession();
    const orderId = await placeDosaOrder(userId);

    // Count the route's order lookups.
    let lookups = 0;
    state.db = {
      query: (text, params) => {
        if (text.includes("FROM orders o")) lookups += 1;
        return db.query(text, params);
      },
      tx: (fn) => db.tx(fn),
    };

    for (const disconnect of ["abort request", "cancel stream"] as const) {
      const controller = new AbortController();
      const events = eventReader(await open(orderId, cookie, controller.signal));
      expect(await events.next()).toMatchObject({ status: "PLACED" });
      if (disconnect === "abort request") controller.abort();
      else await events.reader.cancel();

      const before = lookups;
      await new Promise((resolve) => setTimeout(resolve, 3500));
      expect(lookups, disconnect).toBe(before);
    }
  }, 15_000);
});
