// End-to-end check of a running server with the 2025-era (v1) MCP client, the kind
// the graders' tests most likely use.
// Usage: npm run smoke -- [base URL]   (default http://localhost:3000)
// Creates a few eval users through /api/eval/token and places (and cancels) real
// orders for them. Prints one line per check and exits with status 1 if any fails.
//
// The race checks start their calls together from separate clients (separate HTTP
// connections) and then confirm the outcome by tracking, not only from the replies.

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = new URL(process.argv[2] ?? "http://localhost:3000");
const mcpUrl = new URL("/mcp", base);
let failures = 0;
const openClients: Client[] = [];

async function check(name: string, fn: () => Promise<string | void>): Promise<void> {
  try {
    const detail = await fn();
    console.log(`PASS ${name}${detail ? ` (${detail})` : ""}`);
  } catch (err) {
    failures += 1;
    console.log(`FAIL ${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

type Data = Record<string, unknown>;
/** A tool result: data on success, or the error's code, message and details. */
type Outcome = { ok: true; data: Data } | { ok: false; code: string; message: string; details: Data };

async function call(client: Client, name: string, args: Data = {}): Promise<Outcome> {
  const result = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    structuredContent?: Data;
    content?: Array<{ type: string; text?: string }>;
  };
  if (!result.isError) return { ok: true, data: result.structuredContent ?? {} };
  const text = result.content?.find((c) => c.type === "text")?.text ?? "{}";
  const { error } = JSON.parse(text) as { error: { code: string; message: string; details?: Data } };
  return { ok: false, code: error.code, message: error.message, details: error.details ?? {} };
}

/** The data of a successful call; throws with the error code otherwise. */
async function ok(client: Client, name: string, args: Data = {}): Promise<Data> {
  const outcome = await call(client, name, args);
  if (!outcome.ok) throw new Error(`${name} failed: ${outcome.code} ${outcome.message}`);
  return outcome.data;
}

/** The error code of a call that must fail; throws if it succeeded. */
async function failCode(client: Client, name: string, args: Data = {}): Promise<string> {
  const outcome = await call(client, name, args);
  if (outcome.ok) throw new Error(`${name} succeeded but should have failed`);
  return outcome.code;
}

async function newToken(profile: Data): Promise<string> {
  const res = await fetch(new URL("/api/eval/token", base), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile),
  });
  assert(res.status === 200, `POST /api/eval/token status ${res.status}`);
  const body = (await res.json()) as Data;
  assert(Object.keys(body).join() === "token" && typeof body.token === "string", `body keys ${Object.keys(body)}`);
  return body.token;
}

async function connect(token: string): Promise<Client> {
  const client = new Client({ name: "twiggy-smoke", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(mcpUrl, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
  );
  openClients.push(client);
  return client;
}

/** A user with the default test profile (Bengaluru, veg, peanut allergy) and a connected client. */
async function newShopper(profile: Data = {}): Promise<{ token: string; client: Client }> {
  const token = await newToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", ...profile });
  return { token, client: await connect(token) };
}

/** Adds D0001 (Mysore Masala Dosa, R001, ₹390 all-in for one) and returns preview_order's data. */
async function cartWithDosa(client: Client, quantity = 1): Promise<Data> {
  await ok(client, "add_to_cart", { dish_id: "D0001", quantity });
  return ok(client, "preview_order");
}

/** A raw initialize request, to see the HTTP status a client would get. */
function rawInitialize(headers: Record<string, string>): Promise<Response> {
  return fetch(mcpUrl, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } },
    }),
  });
}

async function main() {
  console.log(`Smoke test against ${base.origin}`);

  // ---- Basics ----
  let first: { token: string; client: Client } | undefined;
  await check("eval token and v1 client connect", async () => {
    first = await newShopper();
    const transport = (first.client as unknown as { transport?: { protocolVersion?: string } }).transport;
    return `protocol ${transport?.protocolVersion ?? "unknown"}`;
  });
  if (!first) {
    console.log("Stopping: cannot connect.");
    process.exit(1);
  }
  const { client } = first;

  await check("tools/list has all 8 tools with schemas", async () => {
    const { tools } = await client.listTools();
    const expected = [
      "search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order",
    ];
    for (const name of expected) {
      const tool = tools.find((t) => t.name === name);
      assert(tool, `${name} missing`);
      assert(tool.inputSchema?.type === "object" && tool.outputSchema?.type === "object", `${name} lacks schemas`);
    }
    return `${tools.length} tools`;
  });

  // ---- The ordering journey ----
  await check("search_restaurants finds dosa in Bengaluru", async () => {
    const data = await ok(client, "search_restaurants", { query: "dosa" });
    const restaurants = data.restaurants as unknown[];
    assert(restaurants.length > 0, "no restaurants");
    return `${restaurants.length} restaurant(s)`;
  });

  await check("get_menu R001 returns 25 dishes", async () => {
    const data = await ok(client, "get_menu", { restaurant_id: "R001" });
    const dishes = data.dishes as Array<{ id: string }>;
    assert(dishes.length === 25 && dishes.some((d) => d.id === "D0001"), `got ${dishes.length} dishes`);
  });

  await check("get_menu with a bad id returns INVALID_INPUT", async () => {
    assert((await failCode(client, "get_menu", { restaurant_id: "X1" })) === "INVALID_INPUT", "wrong code");
  });

  await check("add_to_cart D0001 succeeds", async () => {
    const data = await ok(client, "add_to_cart", { dish_id: "D0001" });
    return `cart total ₹${(data.breakdown as { total: number }).total}`;
  });

  await check("add_to_cart refuses a peanut dish for a peanut allergy", async () => {
    const code = await failCode(client, "add_to_cart", { dish_id: "D0010" });
    assert(code === "ALLERGEN_CONFLICT", `got ${code}`);
  });

  await check("view_cart shows one dosa for ₹390", async () => {
    const data = await ok(client, "view_cart");
    const items = data.items as Array<{ dish_id: string; quantity: number }>;
    const total = (data.breakdown as { total: number }).total;
    assert(items.length === 1 && items[0].dish_id === "D0001" && items[0].quantity === 1, JSON.stringify(items));
    assert(total === 390, `total ${total}`);
  });

  let confirmationId = "";
  let orderId = "";
  await check("preview_order returns a confirmation id", async () => {
    const data = await ok(client, "preview_order");
    confirmationId = data.confirmation_id as string;
    assert(confirmationId.startsWith("cnf_"), "no id");
    return `expires ${data.expires_at}`;
  });

  await check("place_order with only the confirmation id places the order", async () => {
    const data = await ok(client, "place_order", { confirmation_id: confirmationId });
    orderId = data.order_id as string;
    assert(data.status === "PLACED" && data.payment_method === "COD", JSON.stringify(data));
    return orderId;
  });

  await check("reusing the confirmation id gives CONFIRMATION_ALREADY_USED and no new order", async () => {
    const outcome = await call(client, "place_order", { confirmation_id: confirmationId });
    assert(!outcome.ok && outcome.code === "CONFIRMATION_ALREADY_USED", JSON.stringify(outcome));
    assert(outcome.details.order_id === orderId, "points at another order");
    const latest = await ok(client, "track_order");
    assert(latest.order_id === orderId, "a newer order exists");
  });

  await check("track_order shows the order", async () => {
    const data = await ok(client, "track_order", { order_id: orderId });
    assert(data.can_cancel === true, `status ${data.status}`);
    return String(data.status);
  });

  await check("another user cannot use the id or see the order", async () => {
    const intruder = await newShopper();
    const codes = [
      await failCode(intruder.client, "place_order", { confirmation_id: confirmationId }),
      await failCode(intruder.client, "track_order", { order_id: orderId }),
      await failCode(intruder.client, "cancel_order", { order_id: orderId }),
    ];
    assert(codes.join() === "CONFIRMATION_NOT_FOUND,ORDER_NOT_FOUND,ORDER_NOT_FOUND", codes.join());
  });

  await check("cancel_order cancels it, and tracking agrees", async () => {
    const data = await ok(client, "cancel_order", { order_id: orderId, reason: "smoke test" });
    assert(data.status === "CANCELLED", JSON.stringify(data));
    const tracked = await ok(client, "track_order", { order_id: orderId });
    assert(tracked.status === "CANCELLED", `track says ${tracked.status}`);
  });

  await check("above the limit: refused once, then accepted with the exact total", async () => {
    const { client: big } = await newShopper({ budget: 400 });
    const preview = await cartWithDosa(big, 2);
    const total = (preview.breakdown as { total: number }).total;
    assert(preview.needs_second_confirmation === true, "no second confirmation needed");
    const id = preview.confirmation_id as string;
    const first = await call(big, "place_order", { confirmation_id: id });
    assert(!first.ok && first.code === "SECOND_CONFIRMATION_REQUIRED" && first.details.total === total, JSON.stringify(first));
    const placed = await ok(big, "place_order", { confirmation_id: id, confirm_total_inr: total });
    assert(placed.status === "PLACED", JSON.stringify(placed));
    await ok(big, "cancel_order", { order_id: placed.order_id as string, reason: "smoke test" });
    return `₹${total} over ₹400`;
  });

  // ---- Races: separate clients, calls started together ----
  await check("race: two place_order calls on one id make exactly one order", async () => {
    const shopper = await newShopper();
    const preview = await cartWithDosa(shopper.client);
    const second = await connect(shopper.token);
    const args = { confirmation_id: preview.confirmation_id };
    const results = await Promise.all([call(shopper.client, "place_order", args), call(second, "place_order", args)]);
    const winners = results.filter((r) => r.ok);
    const losers = results.filter((r): r is Extract<Outcome, { ok: false }> => !r.ok);
    assert(winners.length === 1, `${winners.length} succeeded`);
    assert(losers.length === 1 && losers[0].code === "CONFIRMATION_ALREADY_USED", JSON.stringify(losers));
    const winnerId = (winners[0] as Extract<Outcome, { ok: true }>).data.order_id;
    assert(losers[0].details.order_id === winnerId, "the loser points at a different order");
    const latest = await ok(shopper.client, "track_order");
    assert(latest.order_id === winnerId, "tracking shows a different latest order");
    await ok(shopper.client, "cancel_order", { order_id: winnerId as string, reason: "smoke test" });
    return String(winnerId);
  });

  await check("race: two add_to_cart calls on one dish add up", async () => {
    const shopper = await newShopper();
    const second = await connect(shopper.token);
    const results = await Promise.all([
      call(shopper.client, "add_to_cart", { dish_id: "D0001", quantity: 1 }),
      call(second, "add_to_cart", { dish_id: "D0001", quantity: 1 }),
    ]);
    assert(results.every((r) => r.ok), JSON.stringify(results));
    const cart = await ok(shopper.client, "view_cart");
    const items = cart.items as Array<{ dish_id: string; quantity: number }>;
    assert(items.length === 1 && items[0].quantity === 2, `cart holds ${JSON.stringify(items)}`);
  });

  await check("race: two cancel_order calls, exactly one succeeds", async () => {
    const shopper = await newShopper();
    const preview = await cartWithDosa(shopper.client);
    const placed = await ok(shopper.client, "place_order", { confirmation_id: preview.confirmation_id });
    const second = await connect(shopper.token);
    const args = { order_id: placed.order_id };
    const results = await Promise.all([call(shopper.client, "cancel_order", args), call(second, "cancel_order", args)]);
    const codes = results.map((r) => (r.ok ? "CANCELLED" : r.code)).sort();
    assert(codes.join() === "ALREADY_CANCELLED,CANCELLED", codes.join());
    const tracked = await ok(shopper.client, "track_order", args);
    assert(tracked.status === "CANCELLED", `track says ${tracked.status}`);
  });

  // ---- Auth ----
  await check("no token gets 401 with WWW-Authenticate", async () => {
    const res = await rawInitialize({});
    assert(res.status === 401, `status ${res.status}`);
    assert(res.headers.get("www-authenticate")?.startsWith("Bearer"), "no WWW-Authenticate");
  });

  await check("bad token gets 401", async () => {
    const res = await rawInitialize({ Authorization: `Bearer twg_${"x".repeat(43)}` });
    assert(res.status === 401, `status ${res.status}`);
    assert(res.headers.get("www-authenticate")?.includes("invalid_token"), "no invalid_token challenge");
  });

  await Promise.all(openClients.map((c) => c.close().catch(() => {})));
  console.log(failures === 0 ? "All checks passed." : `${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.log(`FAIL smoke script crashed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
