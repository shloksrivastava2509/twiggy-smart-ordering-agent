import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createToken, verifyToken } from "@/lib/domain/auth";
import { createTestDb, type TestDb } from "../helpers/db";
import { ageOrder, createUser, DISH } from "./fixtures";

// The route handlers call getDb(). Here getDb returns the in-memory PGlite database.
const state = vi.hoisted(() => ({ db: undefined as TestDb | undefined }));
vi.mock(import("@/lib/db/client"), async (importOriginal) => ({
  ...(await importOriginal()),
  getDb: () => {
    if (!state.db) throw new Error("test database not ready");
    return state.db;
  },
}));

import * as restaurants from "@/app/api/restaurants/route";
import * as menu from "@/app/api/restaurants/[id]/menu/route";
import * as cart from "@/app/api/cart/route";
import * as preview from "@/app/api/orders/preview/route";
import * as orders from "@/app/api/orders/route";
import * as order from "@/app/api/orders/[id]/route";
import * as cancel from "@/app/api/orders/[id]/cancel/route";
import * as profile from "@/app/api/profile/route";
import * as mcpToken from "@/app/api/profile/mcp-token/route";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
  state.db = db;
}, 60_000);

afterAll(async () => {
  await db.close();
});

type Who = { userId: string; cookie: string };

/** A new user with a session cookie. */
async function newUser(): Promise<Who> {
  const userId = await createUser(db);
  return { userId, cookie: `twiggy_session=${await createToken(db, userId, "session")}` };
}

function request(path: string, method: string, who?: Who, body?: unknown): NextRequest {
  const headers: Record<string, string> = {};
  if (who) headers.cookie = who.cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

const idParam = (id: string) => ({ params: Promise.resolve({ id }) });

/** Adds a dish, previews and places: returns the order id. */
async function placeOrderFor(who: Who, dish: string = DISH.dosa): Promise<string> {
  await cart.POST(request("/api/cart", "POST", who, { dish_id: dish, replace_cart: true }));
  const p = await (await preview.POST(request("/api/orders/preview", "POST", who))).json();
  const res = await orders.POST(request("/api/orders", "POST", who, { confirmation_id: p.confirmation_id }));
  expect(res.status).toBe(201);
  return (await res.json()).order_id;
}

describe("every route needs a session", () => {
  it("gives 401 without a cookie", async () => {
    const calls: Array<[string, Promise<Response>]> = [
      ["GET restaurants", restaurants.GET(request("/api/restaurants", "GET"))],
      ["GET menu", menu.GET(request("/api/restaurants/R001/menu", "GET"), idParam("R001"))],
      ["GET cart", cart.GET(request("/api/cart", "GET"))],
      ["POST cart", cart.POST(request("/api/cart", "POST", undefined, { dish_id: DISH.dosa }))],
      ["DELETE cart", cart.DELETE(request("/api/cart", "DELETE"))],
      ["POST preview", preview.POST(request("/api/orders/preview", "POST"))],
      ["POST orders", orders.POST(request("/api/orders", "POST", undefined, { confirmation_id: "cnf_x" }))],
      ["GET orders", orders.GET(request("/api/orders", "GET"))],
      ["GET order", order.GET(request("/api/orders/ord_x", "GET"), idParam("ord_x"))],
      ["POST cancel", cancel.POST(request("/api/orders/ord_x/cancel", "POST"), idParam("ord_x"))],
      ["GET profile", profile.GET(request("/api/profile", "GET"))],
      ["PATCH profile", profile.PATCH(request("/api/profile", "PATCH", undefined, { name: "x" }))],
      ["POST mcp-token", mcpToken.POST(request("/api/profile/mcp-token", "POST"))],
    ];
    for (const [name, call] of calls) {
      const res = await call;
      expect(res.status, name).toBe(401);
      expect((await res.json()).error.code, name).toBe("UNAUTHORIZED");
    }
  });

  it("refuses a bearer-style token used as a session cookie", async () => {
    const { userId } = await newUser();
    const mcp = await createToken(db, userId, "mcp");
    const res = await cart.GET(request("/api/cart", "GET", { userId, cookie: `twiggy_session=${mcp}` }));
    expect(res.status).toBe(401);
  });
});

describe("search to cancel", () => {
  it("runs the whole path through the routes", async () => {
    const who = await newUser();

    const search = await restaurants.GET(request("/api/restaurants?query=dosa&max_total=500&limit=3", "GET", who));
    expect(search.status).toBe(200);
    const found = await search.json();
    expect(found.restaurants.length).toBeGreaterThan(0);
    const restaurantId = found.restaurants[0].id;

    const menuRes = await menu.GET(request(`/api/restaurants/${restaurantId}/menu`, "GET", who), idParam(restaurantId));
    expect(menuRes.status).toBe(200);
    expect((await menuRes.json()).restaurant.id).toBe(restaurantId);

    const add = await cart.POST(request("/api/cart", "POST", who, { dish_id: DISH.dosa, quantity: 2 }));
    expect(add.status).toBe(200);
    const viewed = await (await cart.GET(request("/api/cart", "GET", who))).json();
    expect(viewed.items).toMatchObject([{ dish_id: DISH.dosa, quantity: 2 }]);

    const p = await preview.POST(request("/api/orders/preview", "POST", who));
    expect(p.status).toBe(200);
    const previewBody = await p.json();
    expect(previewBody.confirmation_id).toMatch(/^cnf_/);

    const placed = await orders.POST(request("/api/orders", "POST", who, { confirmation_id: previewBody.confirmation_id }));
    expect(placed.status).toBe(201);
    const orderId = (await placed.json()).order_id;

    const list = await (await orders.GET(request("/api/orders", "GET", who))).json();
    expect(list.orders).toMatchObject([{ order_id: orderId, status: "PLACED", total: 750, can_cancel: true }]);

    const tracked = await order.GET(request(`/api/orders/${orderId}`, "GET", who), idParam(orderId));
    expect(tracked.status).toBe(200);
    expect((await tracked.json()).status).toBe("PLACED");

    const cancelled = await cancel.POST(request(`/api/orders/${orderId}/cancel`, "POST", who), idParam(orderId));
    expect(cancelled.status).toBe(200);
    expect((await cancelled.json()).status).toBe("CANCELLED");

    const again = await cancel.POST(request(`/api/orders/${orderId}/cancel`, "POST", who, { reason: "oops" }), idParam(orderId));
    expect(again.status).toBe(409);
  });

  it("clears the cart", async () => {
    const who = await newUser();
    await cart.POST(request("/api/cart", "POST", who, { dish_id: DISH.dosa }));
    const res = await cart.DELETE(request("/api/cart", "DELETE", who));
    expect(res.status).toBe(200);
    expect((await res.json()).items).toEqual([]);
  });
});

describe("profile", () => {
  it("reads, updates and issues an MCP token for the session user only", async () => {
    const who = await newUser();
    const got = await profile.GET(request("/api/profile", "GET", who));
    expect((await got.json()).user.id).toBe(who.userId);

    const patched = await profile.PATCH(request("/api/profile", "PATCH", who, { name: "Changed", budget_inr: 900 }));
    expect(patched.status).toBe(200);
    expect((await patched.json()).user).toMatchObject({ id: who.userId, name: "Changed", budget_inr: 900 });

    const bad = await profile.PATCH(request("/api/profile", "PATCH", who, { user_id: "someone-else" }));
    expect(bad.status).toBe(400);

    const issued = await mcpToken.POST(request("/api/profile/mcp-token", "POST", who));
    expect(issued.status).toBe(201);
    const { token } = await issued.json();
    expect(await verifyToken(db, token, ["mcp"])).toBe(who.userId);
  });
});

describe("other users cannot see my things", () => {
  it("gives user B a 404 for user A's order and confirmation", async () => {
    const a = await newUser();
    const b = await newUser();
    const orderId = await placeOrderFor(a);

    const tracked = await order.GET(request(`/api/orders/${orderId}`, "GET", b), idParam(orderId));
    expect(tracked.status).toBe(404);
    const cancelled = await cancel.POST(request(`/api/orders/${orderId}/cancel`, "POST", b), idParam(orderId));
    expect(cancelled.status).toBe(404);
    expect((await (await orders.GET(request("/api/orders", "GET", b))).json()).orders).toEqual([]);

    await cart.POST(request("/api/cart", "POST", a, { dish_id: DISH.idli, replace_cart: true }));
    const p = await (await preview.POST(request("/api/orders/preview", "POST", a))).json();
    const stolen = await orders.POST(request("/api/orders", "POST", b, { confirmation_id: p.confirmation_id }));
    expect(stolen.status).toBe(404);
    expect((await stolen.json()).error.code).toBe("CONFIRMATION_NOT_FOUND");

    // A's order was not touched.
    const mine = await order.GET(request(`/api/orders/${orderId}`, "GET", a), idParam(orderId));
    expect((await mine.json()).status).toBe("PLACED");
  });
});

describe("bad input gives 400", () => {
  it("refuses malformed JSON and bodies that are not objects", async () => {
    const who = await newUser();
    for (const body of ["{not json", "null", "[1,2]", '"text"', "5"]) {
      const res = await cart.POST(request("/api/cart", "POST", who, body));
      expect(res.status, body).toBe(400);
      expect((await res.json()).error.code).toBe("INVALID_INPUT");
      expect((await orders.POST(request("/api/orders", "POST", who, body))).status, body).toBe(400);
      expect((await preview.POST(request("/api/orders/preview", "POST", who, body))).status, body).toBe(400);
      expect((await profile.PATCH(request("/api/profile", "PATCH", who, body))).status, body).toBe(400);
      expect(
        (await cancel.POST(request("/api/orders/ord_x/cancel", "POST", who, body), idParam("ord_x"))).status,
        body,
      ).toBe(400);
    }
  });

  it("allows an empty body for preview and cancel", async () => {
    const who = await newUser();
    // Empty cart: preview gets past the body and fails on the cart (409), not on the body.
    expect((await preview.POST(request("/api/orders/preview", "POST", who))).status).toBe(409);
    // Unknown order: cancel gets past the body and fails with 404.
    const res = await cancel.POST(request("/api/orders/ord_x/cancel", "POST", who), idParam("ord_x"));
    expect(res.status).toBe(404);
  });

  it("refuses bad query numbers, booleans and values", async () => {
    const who = await newUser();
    const bad = [
      "max_total=abc",
      "max_total=",
      "max_total=Infinity",
      "max_eta_minutes=NaN",
      "min_spice=hot",
      "limit=x",
      "max_price=1e999",
      "veg_only=yes",
      "max_total=0",
      "diet=vegan",
    ];
    for (const q of bad) {
      const res = await restaurants.GET(request(`/api/restaurants?${q}`, "GET", who));
      expect(res.status, q).toBe(400);
      expect((await res.json()).error.code, q).toBe("INVALID_INPUT");
    }
    const menuRes = await menu.GET(request("/api/restaurants/R001/menu?max_total=abc", "GET", who), idParam("R001"));
    expect(menuRes.status).toBe(400);
  });

  it("accepts comma-separated lists and numbers", async () => {
    const who = await newUser();
    const res = await restaurants.GET(
      request("/api/restaurants?query=dosa&avoid_allergens=peanut,dairy&min_rating=3.5&max_eta_minutes=60&veg_only=true", "GET", who),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).applied.allergens).toEqual(expect.arrayContaining(["peanut", "dairy"]));
  });

  it("gives 404 for an unknown restaurant", async () => {
    const who = await newUser();
    const res = await menu.GET(request("/api/restaurants/R999/menu", "GET", who), idParam("R999"));
    expect(res.status).toBe(404);
  });
});

describe("GET /api/orders", () => {
  it("lists only my orders, newest first", async () => {
    const a = await newUser();
    const b = await newUser();
    const first = await placeOrderFor(a, DISH.dosa);
    await ageOrder(db, first, 200);
    const second = await placeOrderFor(a, DISH.idli);
    await ageOrder(db, second, 140);
    const third = await placeOrderFor(a, DISH.upma);
    const theirs = await placeOrderFor(b, DISH.dosa);

    const list = (await (await orders.GET(request("/api/orders", "GET", a))).json()).orders;
    expect(list.map((o: { order_id: string }) => o.order_id)).toEqual([third, second, first]);
    expect(list.map((o: { status: string }) => o.status)).toEqual(["PLACED", "OUT_FOR_DELIVERY", "DELIVERED"]);
    expect(list[0]).toMatchObject({ restaurant: { id: "R001", name: expect.any(String) }, total: expect.any(Number), can_cancel: true });
    expect(list[1].can_cancel).toBe(false);

    const other = (await (await orders.GET(request("/api/orders", "GET", b))).json()).orders;
    expect(other.map((o: { order_id: string }) => o.order_id)).toEqual([theirs]);
  });

  it("returns at most 20 orders", async () => {
    const who = await newUser();
    let newest = "";
    for (let i = 0; i < 21; i++) {
      newest = await placeOrderFor(who);
      if (i < 20) await ageOrder(db, newest, 1000 - i * 10); // older orders have larger ages
    }
    const list = (await (await orders.GET(request("/api/orders", "GET", who))).json()).orders;
    expect(list).toHaveLength(20);
    expect(list[0].order_id).toBe(newest);
  });
});
