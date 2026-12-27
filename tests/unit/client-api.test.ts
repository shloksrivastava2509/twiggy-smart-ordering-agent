// The per-route functions (lib/client/api.ts) call the right method and path with the
// right body, and the browser-side files import server code only as types.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "@/lib/client/api";

afterEach(() => vi.unstubAllGlobals());

function recordRequests() {
  const mock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", mock);
  return () => mock.mock.calls.map(([url, init]) => ({ url, method: init.method, body: init.body }));
}

describe("route functions", () => {
  it.each<[string, () => Promise<unknown>, string, string, unknown]>([
    ["signup", () => api.signup({ email: "a@b.in", password: "secret123", diet: "veg", city: "Delhi" }), "POST", "/api/auth/signup", { email: "a@b.in", password: "secret123", diet: "veg", city: "Delhi" }],
    ["login", () => api.login("a@b.in", "secret123"), "POST", "/api/auth/login", { email: "a@b.in", password: "secret123" }],
    ["logout", () => api.logout(), "POST", "/api/auth/logout", undefined],
    ["getProfile", () => api.getProfile(), "GET", "/api/profile", undefined],
    ["updateProfile", () => api.updateProfile({ budget_inr: 500, allergens: [] }), "PATCH", "/api/profile", { budget_inr: 500, allergens: [] }],
    ["createMcpToken", () => api.createMcpToken(), "POST", "/api/profile/mcp-token", undefined],
    ["getCart", () => api.getCart(), "GET", "/api/cart", undefined],
    ["addToCart", () => api.addToCart({ dish_id: "D1702", quantity: 2 }), "POST", "/api/cart", { dish_id: "D1702", quantity: 2 }],
    ["clearCart", () => api.clearCart(), "DELETE", "/api/cart", undefined],
    ["listOrders", () => api.listOrders(), "GET", "/api/orders", undefined],
    ["trackOrder", () => api.trackOrder("ord_7k2qx9m4tb"), "GET", "/api/orders/ord_7k2qx9m4tb", undefined],
    ["cancelOrder", () => api.cancelOrder("ord_7k2qx9m4tb"), "POST", "/api/orders/ord_7k2qx9m4tb/cancel", {}],
    ["cancelOrder with a reason", () => api.cancelOrder("ord_1", "changed my mind"), "POST", "/api/orders/ord_1/cancel", { reason: "changed my mind" }],
  ])("%s", async (_, call, method, url, body) => {
    const requests = recordRequests();
    await call();
    expect(requests()).toEqual([{ url, method, body: body === undefined ? undefined : JSON.stringify(body) }]);
  });

  it("escapes an order id in the path, so it cannot reach another route", async () => {
    const requests = recordRequests();
    await api.trackOrder("../cart");
    expect(requests()[0].url).toBe("/api/orders/..%2Fcart");
    expect(api.orderEventsUrl("ord_1")).toBe("/api/orders/ord_1/events");
  });

  it("passes the screen's AbortSignal on: aborting it stops the request", async () => {
    let requestSignal: AbortSignal | undefined;
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      requestSignal = init.signal ?? undefined;
      return new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    });
    const controller = new AbortController();
    const pending = api.getCart(controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "ABORTED" });
    expect(requestSignal?.aborted).toBe(true);
  });
});

describe("browser files import server code only as types", () => {
  const root = join(__dirname, "..", "..");
  const files = [
    ...readdirSync(join(root, "lib/client")).map((f) => join("lib/client", f)),
    ...readdirSync(join(root, "components/ui"))
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => join("components/ui", f)),
  ];

  it.each(files)("%s", (file) => {
    const source = readFileSync(join(root, file), "utf8");
    const imports = [...source.matchAll(/^import\s+(type\s+)?[^;]*?from\s+"([^"]+)";/gm)];
    const serverValueImports = imports
      .filter(([, isType, from]) => !isType && from.startsWith("@/lib/") && !from.startsWith("@/lib/client/"))
      .map(([statement]) => statement);
    expect(serverValueImports).toEqual([]);
  });
});
