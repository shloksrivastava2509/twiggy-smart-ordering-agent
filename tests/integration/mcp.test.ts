import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Db } from "@/lib/db/client";
import { createToken } from "@/lib/domain/auth";
import { addToCart, viewCart } from "@/lib/domain/cart";
import { placeOrder, previewOrder } from "@/lib/domain/checkout";
import { getMenu } from "@/lib/domain/menu";
import { cancelOrder, trackOrder } from "@/lib/domain/orders";
import { searchRestaurants } from "@/lib/domain/search";
import { createEvalUser } from "@/lib/domain/users";
import { findTool } from "@/lib/tools/registry";
import { createTestDb, type TestDb } from "../helpers/db";

// The route calls getDb(); here it returns the in-memory PGlite database (or a
// test-specific wrapper of it), so the real route runs against the real schema and seed.
const state = vi.hoisted(() => ({ db: undefined as Db | undefined }));
vi.mock(import("@/lib/db/client"), async (importOriginal) => ({
  ...(await importOriginal()),
  getDb: () => {
    if (!state.db) throw new Error("test database not ready");
    return state.db;
  },
}));

import { DELETE, GET, POST } from "@/app/mcp/route";

let db: TestDb;
let token: string;
let userId: string;

beforeAll(async () => {
  db = await createTestDb();
  state.db = db;
  ({ token, userId } = await createEvalUser(db, { diet: "veg", allergens: ["peanut"], city: "Bengaluru" }));
});

afterAll(async () => {
  await db.close();
});

afterEach(() => {
  state.db = db;
  vi.restoreAllMocks();
});

/** Sends the client's HTTP requests straight to the route handlers, no server needed. */
function routeFetch(url: string | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(url, init);
  if (req.method === "GET") return GET(req);
  if (req.method === "DELETE") return DELETE(req);
  return POST(req);
}

async function connect(bearer = token): Promise<Client> {
  const client = new Client({ name: "test-v1-client", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
    fetch: routeFetch,
    requestInit: { headers: { Authorization: `Bearer ${bearer}` } },
  });
  await client.connect(transport);
  return client;
}

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content: Array<{ type: string; text: string }>;
};

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<Result> {
  return (await client.callTool({ name, arguments: args })) as Result;
}

function initializeRequest(headers: Record<string, string>): Request {
  return new Request("http://localhost/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } },
    }),
  });
}

/** Every key used anywhere inside a JSON Schema. */
function keysIn(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => keysIn(v, into));
  else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      into.add(key);
      keysIn(child, into);
    }
  }
  return into;
}

describe("auth", () => {
  it("answers 401 with a Bearer challenge when the token is missing", async () => {
    const res = await POST(initializeRequest({}));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toBe('Bearer realm="twiggy"');
    expect((await res.json()).error.code).toBe("UNAUTHORIZED");
  });

  it("answers 401 invalid_token for an unknown, malformed or session token", async () => {
    const session = await createToken(db, userId, "session");
    for (const bad of [`twg_${"x".repeat(43)}`, "nonsense", session]) {
      const res = await POST(initializeRequest({ authorization: `Bearer ${bad}` }));
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toContain('error="invalid_token"');
    }
  });

  it("answers a GET probe with 401 without a token and 405 with one", async () => {
    expect((await GET(new Request("http://localhost/mcp"))).status).toBe(401);
    const res = await GET(
      new Request("http://localhost/mcp", { headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" } }),
    );
    expect(res.status).toBe(405);
  });

  it("accepts mcp tokens as well as eval tokens", async () => {
    const client = await connect(await createToken(db, userId, "mcp"));
    expect((await client.listTools()).tools.length).toBeGreaterThan(0);
    await client.close();
  });
});

describe("tools/list", () => {
  it("publishes all eight tools with clean input and output schemas", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((t) => t.name)).toEqual([
      "search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order",
    ]);
    const readOnly = ["search_restaurants", "get_menu", "view_cart", "track_order"];

    for (const tool of tools) {
      expect(tool.description).toBeTruthy();
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(readOnly.includes(tool.name));
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.outputSchema?.type).toBe("object");
      // Keywords Gemini function declarations reject, and unions.
      const inputKeys = keysIn(tool.inputSchema);
      for (const banned of ["$schema", "anyOf", "oneOf", "allOf", "additionalProperties", "$ref", "$defs"]) {
        expect(inputKeys.has(banned), `${tool.name} input uses ${banned}`).toBe(false);
      }
      expect(keysIn(tool.outputSchema).has("$schema")).toBe(false);
      // One type per field: some clients refuse `type: ["number", "null"]`.
      expect(JSON.stringify(tool)).not.toContain('"type":[');
      // Every input field tells a model when to use it.
      for (const [field, schema] of Object.entries(tool.inputSchema.properties ?? {})) {
        expect((schema as { description?: string }).description, `${tool.name}.${field}`).toBeTruthy();
      }
    }

    const place = tools.find((t) => t.name === "place_order")!;
    expect(place.inputSchema.required).toEqual(["confirmation_id"]);
    expect(place.annotations).toMatchObject({ destructiveHint: true, idempotentHint: true });
    // Dates are published as plain strings.
    expect(JSON.stringify(place.outputSchema)).toContain('"placed_at":{"type":"string"');

    const menu = tools.find((t) => t.name === "get_menu")!;
    expect(menu.inputSchema.required).toEqual(["restaurant_id"]);
    expect(Object.keys(menu.inputSchema.properties ?? {})).toEqual([
      "restaurant_id", "avoid_allergens", "diet", "max_total", "budget_mode", "max_eta_minutes",
    ]);
  });
});

describe("tools/call", () => {
  it("get_menu R001 returns 25 dishes as structuredContent and the same compact JSON as text", async () => {
    const client = await connect();
    const result = await call(client, "get_menu", { restaurant_id: "R001" });
    await client.close();
    expect(result.isError).toBeFalsy();
    const dishes = result.structuredContent!.dishes as Array<{ id: string }>;
    expect(dishes).toHaveLength(25);
    expect(dishes.map((d) => d.id)).toContain("D0001");
    expect(result.content).toHaveLength(1);
    expect(result.content[0].text).toBe(JSON.stringify(result.structuredContent));
    expect(result.content[0].text).not.toContain("\n");
  });

  it("search_restaurants answers for the token's user and ignores unknown arguments", async () => {
    const client = await connect();
    const result = await call(client, "search_restaurants", { query: "dosa", city: "Mumbai", user_id: "someone" });
    await client.close();
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ city: "Bengaluru", applied: { diet: "veg", allergens: ["peanut"] } });
    expect((result.structuredContent!.restaurants as unknown[]).length).toBeGreaterThan(0);
  });

  it("treats null options as not given, but still requires required ones", async () => {
    const client = await connect();
    const ok = await call(client, "search_restaurants", { query: "dosa", limit: null, cuisine: null, max_total: null });
    expect(ok.isError).toBeFalsy();
    const missing = await call(client, "get_menu", { restaurant_id: null });
    expect(missing.isError).toBe(true);
    await client.close();
  });

  it("sends instructions when a client connects", async () => {
    const client = await connect();
    expect(client.getInstructions()).toContain("Never place an order the user has not agreed to");
    await client.close();
  });

  it("returns invalid arguments as an INVALID_INPUT result a model can correct", async () => {
    const client = await connect();
    const result = await call(client, "get_menu", { restaurant_id: "X1" });
    const badLimit = await call(client, "search_restaurants", { limit: 500, min_spice: "hot" });
    await client.close();
    for (const r of [result, badLimit]) {
      expect(r.isError).toBe(true);
      expect(r.structuredContent).toBeUndefined();
      const body = JSON.parse(r.content[0].text);
      expect(body.error.code).toBe("INVALID_INPUT");
      expect(body.error.next_step).toBeTruthy();
    }
    expect(JSON.parse(badLimit.content[0].text).error.message).toMatch(/limit.*min_spice|min_spice.*limit/);
  });

  it("returns domain errors as text with code, message and next_step", async () => {
    const client = await connect();
    const result = await call(client, "get_menu", { restaurant_id: "R999" });
    await client.close();
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({
      error: {
        code: "RESTAURANT_NOT_FOUND",
        message: "No restaurant with id R999.",
        next_step: "Use search_restaurants to find restaurant ids.",
        details: {},
      },
    });
  });

  it("hides unexpected errors behind a generic message", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // Token checks work, but the menu query fails with internal details.
    state.db = {
      query: (text, params) =>
        text.includes("FROM restaurants") ? Promise.reject(new Error("relation secret_table missing")) : db.query(text, params),
      tx: (fn) => db.tx(fn),
    };
    const client = await connect();
    const result = await call(client, "get_menu", { restaurant_id: "R001" });
    await client.close();
    expect(result.isError).toBe(true);
    expect(result.content[0].text).not.toContain("secret_table");
    expect(JSON.parse(result.content[0].text).error.code).toBe("INTERNAL");
    expect(log).toHaveBeenCalled();
  });
});

describe("output schemas", () => {
  // The runner parses results through the output schema, which drops undeclared
  // fields. These compare against the domain directly, so a field added to the
  // domain but not to lib/tools/schemas.ts fails here instead of vanishing.
  const ctx = () => ({ db, userId });

  it("keep every field of a search result", async () => {
    for (const input of [{ query: "dosa" }, { query: "paneer biryani", max_total: 300, max_eta_minutes: 20 }, {}]) {
      const outcome = await findTool("search_restaurants")!.run(ctx(), input);
      expect(outcome).toEqual({ ok: true, data: await searchRestaurants(ctx(), input) });
    }
  });

  it("keep every field of a menu, including a closed restaurant", async () => {
    for (const input of [{ restaurant_id: "R001", max_total: 300 }, { restaurant_id: "R013" }, { restaurant_id: "R002" }]) {
      const outcome = await findTool("get_menu")!.run(ctx(), input);
      expect(outcome).toEqual({ ok: true, data: await getMenu(ctx(), input) });
    }
  });
});

describe("ordering over MCP", () => {
  /** A fresh eval user and a connected client for it. */
  async function newShopper(profile: Record<string, unknown> = {}) {
    const user = await createEvalUser(db, { diet: "veg", allergens: ["peanut"], city: "Bengaluru", ...profile });
    return { ...user, client: await connect(user.token) };
  }

  const errorOf = (r: Result) => JSON.parse(r.content[0].text).error as { code: string; details: Record<string, unknown> };

  it("runs add, view, preview, place, reuse, track and cancel", async () => {
    const { client } = await newShopper();

    const added = await call(client, "add_to_cart", { dish_id: "D0001" });
    expect(added.isError).toBeFalsy();
    const refused = await call(client, "add_to_cart", { dish_id: "D0010" }); // Lemon Rice, peanut
    expect(errorOf(refused).code).toBe("ALLERGEN_CONFLICT");

    const cart = await call(client, "view_cart", {});
    expect(cart.structuredContent).toMatchObject({ items: [{ dish_id: "D0001", quantity: 1 }], breakdown: { total: 390 } });

    const preview = await call(client, "preview_order", {});
    const confirmationId = preview.structuredContent!.confirmation_id as string;
    expect(typeof preview.structuredContent!.expires_at).toBe("string");

    const placed = await call(client, "place_order", { confirmation_id: confirmationId });
    expect(placed.structuredContent).toMatchObject({ status: "PLACED", breakdown: { total: 390 } });
    const orderId = placed.structuredContent!.order_id as string;

    const again = await call(client, "place_order", { confirmation_id: confirmationId });
    expect(errorOf(again)).toMatchObject({ code: "CONFIRMATION_ALREADY_USED", details: { order_id: orderId } });

    const tracked = await call(client, "track_order", {});
    expect(tracked.structuredContent).toMatchObject({ order_id: orderId, status: "PLACED", can_cancel: true });

    const cancelled = await call(client, "cancel_order", { order_id: orderId, reason: "changed my mind" });
    expect(cancelled.structuredContent).toMatchObject({ order_id: orderId, status: "CANCELLED" });
    const twice = await call(client, "cancel_order", { order_id: orderId });
    expect(errorOf(twice).code).toBe("ALREADY_CANCELLED");
    await client.close();
  });

  it("preview_order takes an allergy stated after the dish was added", async () => {
    const { client } = await newShopper({ allergens: [] });
    await call(client, "add_to_cart", { dish_id: "D0010" }); // Lemon Rice, peanut
    const refused = await call(client, "preview_order", { avoid_allergens: ["peanuts"] });
    expect(errorOf(refused).code).toBe("ALLERGEN_CONFLICT");
    const cart = await call(client, "view_cart", {});
    expect(cart.structuredContent).toMatchObject({ warnings: [{ code: "ALLERGEN_CONFLICT", blocking: true }] });
    await client.close();
  });

  it("never lets another user use a confirmation id or see an order", async () => {
    const owner = await newShopper();
    await call(owner.client, "add_to_cart", { dish_id: "D0001" });
    const preview = await call(owner.client, "preview_order", {});
    const confirmationId = preview.structuredContent!.confirmation_id as string;

    const intruder = await newShopper();
    expect(errorOf(await call(intruder.client, "place_order", { confirmation_id: confirmationId })).code).toBe(
      "CONFIRMATION_NOT_FOUND",
    );

    const placed = await call(owner.client, "place_order", { confirmation_id: confirmationId });
    const orderId = placed.structuredContent!.order_id as string;
    expect(errorOf(await call(intruder.client, "track_order", { order_id: orderId })).code).toBe("ORDER_NOT_FOUND");
    expect(errorOf(await call(intruder.client, "cancel_order", { order_id: orderId })).code).toBe("ORDER_NOT_FOUND");
    expect(errorOf(await call(intruder.client, "track_order", {})).code).toBe("NO_ORDERS");
    await owner.client.close();
    await intruder.client.close();
  });

  it("asks for a second confirmation above the user's limit, then accepts the exact total", async () => {
    const { client } = await newShopper({ budget: 400 });
    await call(client, "add_to_cart", { dish_id: "D0001", quantity: 2 });
    const preview = await call(client, "preview_order", {});
    expect(preview.structuredContent).toMatchObject({ needs_second_confirmation: true, limit_inr: 400 });
    const confirmationId = preview.structuredContent!.confirmation_id as string;
    const total = (preview.structuredContent!.breakdown as { total: number }).total;

    const first = await call(client, "place_order", { confirmation_id: confirmationId, confirm_total_inr: total });
    expect(errorOf(first)).toMatchObject({ code: "SECOND_CONFIRMATION_REQUIRED", details: { total } });
    const wrong = await call(client, "place_order", { confirmation_id: confirmationId, confirm_total_inr: total - 1 });
    expect(errorOf(wrong).code).toBe("SECOND_CONFIRMATION_MISMATCH");
    const placed = await call(client, "place_order", { confirmation_id: confirmationId, confirm_total_inr: total });
    expect(placed.structuredContent).toMatchObject({ status: "PLACED", breakdown: { total } });
    await client.close();
  });

  it("makes one order from two simultaneous place_order calls (serialised on PGlite; Neon is in the smoke test)", async () => {
    const shopper = await newShopper();
    await call(shopper.client, "add_to_cart", { dish_id: "D0001" });
    const preview = await call(shopper.client, "preview_order", {});
    const second = await connect(shopper.token);
    const args = { confirmation_id: preview.structuredContent!.confirmation_id };
    const results = await Promise.all([call(shopper.client, "place_order", args), call(second, "place_order", args)]);
    expect(results.filter((r) => !r.isError)).toHaveLength(1);
    expect(errorOf(results.find((r) => r.isError)!).code).toBe("CONFIRMATION_ALREADY_USED");
    const [{ n }] = await db.query<{ n: number }>(`SELECT count(*) AS n FROM orders WHERE user_id = $1`, [shopper.userId]);
    expect(n).toBe(1);
    await shopper.client.close();
    await second.close();
  });
});

describe("output schemas of the ordering tools", () => {
  // Each domain result must pass its output schema unchanged, apart from Dates
  // becoming ISO strings (the same as JSON.stringify does).
  const asJson = (value: unknown) => JSON.parse(JSON.stringify(value));
  const schemaOf = (name: string) => findTool(name)!.outputSchema;

  it("keep every field of cart, preview, place, track and cancel results", async () => {
    const { userId: shopper } = await createEvalUser(db, { diet: "veg", allergens: [], city: "Bengaluru", budget: 300 });
    const ctx = { db, userId: shopper };

    const added = await addToCart(ctx, { dish_id: "D0001" });
    expect(schemaOf("add_to_cart").parse(added)).toEqual(asJson(added));
    // An unverifiable allergen adds a cart-wide warning (no dish_id).
    await addToCart(ctx, { dish_id: "D0005", avoid_allergens: ["fish"] });
    const viewed = await viewCart(ctx);
    expect(viewed.warnings.map((w) => w.code)).toEqual(["UNVERIFIED_ALLERGEN"]);
    expect(schemaOf("view_cart").parse(viewed)).toEqual(asJson(viewed));

    // Another city's dish may be added (L6), with a blocking warning that has a dish_id.
    const { userId: traveller } = await createEvalUser(db, { diet: "veg", allergens: [], city: "Bengaluru" });
    const elsewhere = await addToCart({ db, userId: traveller }, { dish_id: "D0027" });
    expect(elsewhere.warnings[0]).toMatchObject({ code: "OTHER_CITY", dish_id: "D0027" });
    expect(schemaOf("add_to_cart").parse(elsewhere)).toEqual(asJson(elsewhere));
    const empty = await viewCart({ db, userId });
    expect(schemaOf("view_cart").parse(empty)).toEqual(asJson(empty));

    const preview = await previewOrder(ctx, { max_total: 700, max_eta_minutes: 10 });
    expect(preview.warnings.length).toBeGreaterThan(0);
    expect(schemaOf("preview_order").parse(preview)).toEqual(asJson(preview));

    const first = await placeOrder(ctx, { confirmation_id: preview.confirmation_id }).catch((e) => e);
    expect(first.code).toBe("SECOND_CONFIRMATION_REQUIRED");
    const placed = await placeOrder(ctx, { confirmation_id: preview.confirmation_id, confirm_total_inr: preview.breakdown.total });
    expect(schemaOf("place_order").parse(placed)).toEqual(asJson(placed));

    const tracked = await trackOrder(ctx, {});
    expect(schemaOf("track_order").parse(tracked)).toEqual(asJson(tracked));
    const cancelled = await cancelOrder(ctx, { order_id: placed.order_id });
    expect(schemaOf("cancel_order").parse(cancelled)).toEqual(asJson(cancelled));
    const trackedCancelled = await trackOrder(ctx, {});
    expect(schemaOf("track_order").parse(trackedCancelled)).toEqual(asJson(trackedCancelled));
  });
});
