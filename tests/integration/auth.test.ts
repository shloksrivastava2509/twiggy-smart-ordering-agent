import { createHash } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import intents from "@/data/intents.json";
import { CITIES, CITY_CENTRES } from "@/lib/config";
import { createToken, verifyToken } from "@/lib/domain/auth";
import { DIETS } from "@/lib/domain/diet";
import { getProfile, updateProfile } from "@/lib/domain/users";
import { errorResponse } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";
import { userIdFromAuthorization } from "@/lib/mcp/auth";
import { createTestDb, type TestDb } from "../helpers/db";

// The route handlers call getDb(). Here getDb returns the in-memory PGlite database,
// so the real handlers run against the real schema and seed.
const state = vi.hoisted(() => ({ db: undefined as TestDb | undefined }));
vi.mock(import("@/lib/db/client"), async (importOriginal) => ({
  ...(await importOriginal()),
  getDb: () => {
    if (!state.db) throw new Error("test database not ready");
    return state.db;
  },
}));

import { POST as evalToken } from "@/app/api/eval/token/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";

let db: TestDb;

beforeAll(async () => {
  db = await createTestDb();
  state.db = db;
});

afterAll(async () => {
  await db.close();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function post(path: string, body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function sessionCookieOf(res: Response): string {
  const header = res.headers.get("set-cookie") ?? "";
  const match = /twiggy_session=([^;]*)/.exec(header);
  if (!match) throw new Error("no session cookie set");
  return match[1];
}

function withCookie(token: string): NextRequest {
  return new NextRequest("http://localhost/api/profile", { headers: { cookie: `twiggy_session=${token}` } });
}

let emailCounter = 0;
function newSignup(overrides: Record<string, unknown> = {}) {
  emailCounter += 1;
  return {
    email: `user${emailCounter}@example.com`,
    password: "correct horse battery",
    name: "Asha",
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    address_line: "12 MG Road",
    ...overrides,
  };
}

describe("POST /api/eval/token", () => {
  it("accepts every sample profile in data/intents.json and returns exactly {token}", async () => {
    for (const intent of intents) {
      const res = await evalToken(post("/api/eval/token", intent.profile));
      expect(res.status, JSON.stringify(intent.profile)).toBe(200);
      const body = await res.json();
      expect(Object.keys(body)).toEqual(["token"]);
      expect(body.token).toMatch(/^twg_[A-Za-z0-9_-]{43}$/);

      const userId = await userIdFromAuthorization(db, `Bearer ${body.token}`);
      expect(userId).not.toBeNull();
      const profile = await getProfile(db, userId!);
      const expected = intent.profile as { diet: string; city: string; allergens: string[]; budget?: number };
      expect(profile).toMatchObject({
        is_eval: true,
        email: null,
        diet: expected.diet,
        city: expected.city,
        allergens: expected.allergens,
        other_allergens: [],
        budget_inr: expected.budget ?? 2000,
        eta_cap_minutes: null,
        lat: CITY_CENTRES[profile.city].lat,
        lng: CITY_CENTRES[profile.city].lng,
      });
      const carts = await db.query(`SELECT version FROM carts WHERE user_id = $1`, [userId]);
      expect(carts).toEqual([{ version: 0 }]);
    }
  });

  it("maps allergen words and city aliases, and stores unknown allergens", async () => {
    const res = await evalToken(
      post("/api/eval/token", { diet: "nonveg", allergens: ["nuts", "Milk", "sesame"], city: "bangalore", budget: 500 }),
    );
    expect(res.status).toBe(200);
    const userId = await userIdFromAuthorization(db, `Bearer ${(await res.json()).token}`);
    const profile = await getProfile(db, userId!);
    expect(profile.allergens).toEqual(["dairy", "peanut", "tree_nut"]);
    expect(profile.other_allergens).toEqual(["sesame"]);
    expect(profile.city).toBe("Bengaluru");
    expect(profile.budget_inr).toBe(500);
  });

  it("rejects a bad diet or city with 400 naming the allowed values", async () => {
    const badDiet = await evalToken(post("/api/eval/token", { diet: "pescatarian", allergens: [], city: "Pune" }));
    expect(badDiet.status).toBe(400);
    const dietBody = await badDiet.json();
    expect(dietBody.error.code).toBe("INVALID_INPUT");
    expect(dietBody.error.details.allowed).toEqual([...DIETS]);
    for (const diet of DIETS) expect(dietBody.error.message).toContain(diet);

    const badCity = await evalToken(post("/api/eval/token", { diet: "veg", allergens: [], city: "Atlantis" }));
    expect(badCity.status).toBe(400);
    const cityBody = await badCity.json();
    expect(cityBody.error.details.allowed).toEqual([...CITIES]);
    for (const city of CITIES) expect(cityBody.error.message).toContain(city);
  });

  it("rejects invalid budgets, bodies and JSON with 400", async () => {
    for (const budget of [0, -5, 2.5, 100001, "abc", true]) {
      const res = await evalToken(post("/api/eval/token", { diet: "veg", allergens: [], city: "Pune", budget }));
      expect(res.status, String(budget)).toBe(400);
      expect((await res.json()).error.message).toContain("1 to 100000");
    }
    expect((await evalToken(post("/api/eval/token", "{not json"))).status).toBe(400);
    expect((await evalToken(post("/api/eval/token", [1, 2]))).status).toBe(400);
    expect((await evalToken(post("/api/eval/token", { diet: "veg", city: "Pune", allergens: 5 }))).status).toBe(400);
  });

  it("returns 429 once the daily cap of eval users is reached", async () => {
    const [recent] = await db.query<{ n: number }>(
      `SELECT count(*) AS n FROM users WHERE is_eval AND created_at > now() - interval '24 hours'`,
    );
    vi.stubEnv("EVAL_USERS_DAILY_CAP", String(recent.n));
    const res = await evalToken(post("/api/eval/token", { diet: "veg", allergens: [], city: "Pune" }));
    expect(res.status).toBe(429);
    expect((await res.json()).error.code).toBe("RATE_LIMITED");

    vi.stubEnv("EVAL_USERS_DAILY_CAP", String(recent.n + 1));
    expect((await evalToken(post("/api/eval/token", { diet: "veg", allergens: [], city: "Pune" }))).status).toBe(200);
  });
});

describe("signup", () => {
  it("creates a user with a cart, defaults and a secure session cookie", async () => {
    const input = newSignup({ email: "  Mixed.Case@Example.com " });
    const res = await signup(post("/api/auth/signup", input));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.user).toMatchObject({
      email: "mixed.case@example.com",
      is_eval: false,
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget_inr: 2000,
      eta_cap_minutes: 30,
    });
    expect(body.user).not.toHaveProperty("password_hash");

    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toContain("Path=/");
    expect(cookie).not.toContain("Secure"); // NODE_ENV is "test"

    const userId = await requireSessionUser(db, withCookie(sessionCookieOf(res)));
    expect(userId).toBe(body.user.id);
    expect(await db.query(`SELECT 1 FROM carts WHERE user_id = $1`, [userId])).toHaveLength(1);

    const [stored] = await db.query<{ password_hash: string }>(`SELECT password_hash FROM users WHERE id = $1`, [userId]);
    expect(stored.password_hash).toMatch(/^scrypt\$/);
    expect(stored.password_hash).not.toContain(input.password);
  });

  it("marks the cookie Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const res = await signup(post("/api/auth/signup", newSignup()));
    expect(res.headers.get("set-cookie")).toContain("Secure");
  });

  it("refuses a taken email in any case with EMAIL_TAKEN", async () => {
    const first = newSignup();
    expect((await signup(post("/api/auth/signup", first))).status).toBe(201);
    const again = await signup(post("/api/auth/signup", { ...first, email: first.email.toUpperCase() }));
    expect(again.status).toBe(409);
    expect((await again.json()).error.code).toBe("EMAIL_TAKEN");
  });

  it("lets exactly one of two simultaneous signups with one email succeed", async () => {
    const input = newSignup();
    const results = await Promise.all([
      signup(post("/api/auth/signup", input)),
      signup(post("/api/auth/signup", input)),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.query(`SELECT 1 FROM users WHERE email = $1`, [input.email])).toHaveLength(1);
  });

  it("validates every field and refuses unknown ones", async () => {
    const cases: Record<string, unknown>[] = [
      newSignup({ password: "short" }),
      newSignup({ email: "not-an-email" }),
      newSignup({ diet: "pescatarian" }),
      newSignup({ city: "Paris" }),
      newSignup({ budget_inr: 0 }),
      newSignup({ eta_cap_minutes: 1000 }),
      newSignup({ is_eval: true }),
      newSignup({ id: "00000000-0000-0000-0000-000000000000" }),
    ];
    for (const input of cases) {
      const res = await signup(post("/api/auth/signup", input));
      expect(res.status, JSON.stringify(input)).toBe(400);
      expect((await res.json()).error.code).toBe("INVALID_INPUT");
    }
  });
});

describe("login and logout", () => {
  it("logs in with the right password and sets a session cookie", async () => {
    const input = newSignup();
    await signup(post("/api/auth/signup", input));
    const res = await login(post("/api/auth/login", { email: input.email.toUpperCase(), password: input.password }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.email).toBe(input.email);
    expect(await requireSessionUser(db, withCookie(sessionCookieOf(res)))).toBe(body.user.id);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const input = newSignup();
    await signup(post("/api/auth/signup", input));
    const wrong = await login(post("/api/auth/login", { email: input.email, password: "wrong password!" }));
    const missing = await login(post("/api/auth/login", { email: "nobody@example.com", password: input.password }));
    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(await wrong.json()).toEqual(await missing.json());
    expect(wrong.headers.get("set-cookie")).toBeNull();
  });

  it("refuses a login with a missing email or password", async () => {
    expect((await login(post("/api/auth/login", { email: null, password: "anything" }))).status).toBe(401);
    expect((await login(post("/api/auth/login", { email: "a@example.com" }))).status).toBe(401);
  });

  it("logout deletes the session and clears the cookie", async () => {
    const res = await signup(post("/api/auth/signup", newSignup()));
    const token = sessionCookieOf(res);
    const out = await logout(
      new NextRequest("http://localhost/api/auth/logout", { method: "POST", headers: { cookie: `twiggy_session=${token}` } }),
    );
    expect(out.status).toBe(200);
    expect(out.headers.get("set-cookie")).toMatch(/twiggy_session=;.*Max-Age=0/);
    await expect(requireSessionUser(db, withCookie(token))).rejects.toMatchObject({ code: "UNAUTHORIZED" });

    // Logging out again, or with no cookie, still succeeds.
    expect((await logout(new NextRequest("http://localhost/api/auth/logout", { method: "POST" }))).status).toBe(200);
  });
});

describe("tokens", () => {
  async function newUserId(): Promise<string> {
    const res = await signup(post("/api/auth/signup", newSignup()));
    return (await res.json()).user.id;
  }

  it("stores only the SHA-256 of a token", async () => {
    const userId = await newUserId();
    const token = await createToken(db, userId, "mcp");
    const rows = await db.query<{ token_hash: string }>(`SELECT token_hash FROM tokens WHERE user_id = $1 AND kind = 'mcp'`, [
      userId,
    ]);
    expect(rows).toEqual([{ token_hash: createHash("sha256").update(token).digest("hex") }]);
  });

  it("checks the kind: MCP and eval tokens work as bearers, session tokens do not", async () => {
    const userId = await newUserId();
    const mcp = await createToken(db, userId, "mcp");
    const session = await createToken(db, userId, "session");
    expect(await userIdFromAuthorization(db, `Bearer ${mcp}`)).toBe(userId);
    expect(await userIdFromAuthorization(db, `bearer ${mcp}`)).toBe(userId);
    expect(await userIdFromAuthorization(db, `Bearer ${session}`)).toBeNull();
    expect(await requireSessionUser(db, withCookie(mcp)).catch((e) => e.code)).toBe("UNAUTHORIZED");
  });

  it("refuses missing, malformed, unknown and expired tokens", async () => {
    const userId = await newUserId();
    for (const header of [null, "", "Bearer", "Basic abc", "Bearer twg_short", `Bearer twg_${"A".repeat(43)}`]) {
      expect(await userIdFromAuthorization(db, header)).toBeNull();
    }
    const session = await createToken(db, userId, "session");
    const [row] = await db.query<{ days: number }>(
      `SELECT round(extract(epoch FROM expires_at - created_at) / 86400) AS days FROM tokens
       WHERE token_hash = $1`,
      [createHash("sha256").update(session).digest("hex")],
    );
    expect(row.days).toBe(30);
    await db.query(`UPDATE tokens SET expires_at = now() - interval '1 second' WHERE token_hash = $1`, [
      createHash("sha256").update(session).digest("hex"),
    ]);
    expect(await verifyToken(db, session, ["session"])).toBeNull();
  });
});

describe("profiles", () => {
  async function newUser(): Promise<string> {
    const res = await signup(post("/api/auth/signup", newSignup()));
    return (await res.json()).user.id;
  }

  it("updates allowed fields, moves the user to the new city centre and splits allergens", async () => {
    const userId = await newUser();
    const profile = await updateProfile(db, userId, {
      city: "Mumbai",
      allergens: ["kaju", "fish"],
      budget_inr: "750",
      eta_cap_minutes: null,
      diet: "jain",
    });
    expect(profile).toMatchObject({
      city: "Mumbai",
      lat: CITY_CENTRES.Mumbai.lat,
      lng: CITY_CENTRES.Mumbai.lng,
      allergens: ["tree_nut"],
      other_allergens: ["fish"],
      budget_inr: 750,
      eta_cap_minutes: null,
      diet: "jain",
    });
  });

  it("never takes a user id, email or flags from the body, and validates like signup", async () => {
    const userId = await newUser();
    const other = await newUser();
    for (const body of [
      { user_id: other, city: "Pune" },
      { id: other },
      { email: "x@example.com" },
      { is_eval: true },
      { password_hash: "x" },
      { diet: "pescatarian" },
      { city: "Paris" },
      { budget_inr: 0 },
      { allergens: "x".repeat(201) },
      [],
    ]) {
      await expect(updateProfile(db, userId, body), JSON.stringify(body)).rejects.toMatchObject({
        code: "INVALID_INPUT",
      });
    }
    expect((await getProfile(db, other)).city).toBe("Bengaluru");
    expect((await getProfile(db, userId)).city).toBe("Bengaluru");
  });

  it("changes only the session user's row", async () => {
    const a = await newUser();
    const b = await newUser();
    await updateProfile(db, a, { name: "Changed" });
    expect((await getProfile(db, a)).name).toBe("Changed");
    expect((await getProfile(db, b)).name).toBe("Asha");
  });
});

describe("errorResponse", () => {
  it("hides unexpected errors behind a generic 500 and logs a redacted message", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse(new Error("relation secret_table does not exist"));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("secret_table");
    expect(JSON.parse(text).error.code).toBe("INTERNAL");
    expect(log).toHaveBeenCalledOnce();
  });
});

describe("POST /api/eval/token: near-miss fields and diet spellings", () => {
  async function evalProfile(body: Record<string, unknown>) {
    const res = await evalToken(post("/api/eval/token", body));
    expect(res.status, JSON.stringify(body)).toBe(200);
    const userId = await userIdFromAuthorization(db, `Bearer ${(await res.json()).token}`);
    return getProfile(db, userId!);
  }

  it("reads allergies, allergy and allergen as allergens, and joins them", async () => {
    expect((await evalProfile({ diet: "veg", allergies: ["peanut"], city: "Pune" })).allergens).toEqual(["peanut"]);
    expect((await evalProfile({ diet: "veg", allergy: "milk", city: "Pune" })).allergens).toEqual(["dairy"]);
    expect((await evalProfile({ diet: "veg", allergen: "egg", city: "Pune" })).allergens).toEqual(["egg"]);
    const joined = await evalProfile({ diet: "veg", allergens: ["soy"], allergies: ["peanut"], allergy: "kiwi", city: "Pune" });
    expect(joined.allergens).toEqual(["soy", "peanut"]);
    expect(joined.other_allergens).toEqual(["kiwi"]);
  });

  it("reads budget_inr and max_budget as budget, and refuses two different budgets", async () => {
    expect((await evalProfile({ diet: "veg", allergens: [], city: "Pune", budget_inr: 400 })).budget_inr).toBe(400);
    expect((await evalProfile({ diet: "veg", allergens: [], city: "Pune", max_budget: 300 })).budget_inr).toBe(300);
    expect((await evalProfile({ diet: "veg", allergens: [], city: "Pune", budget: 300, max_budget: 300 })).budget_inr).toBe(300);
    const twoBudgets = await evalToken(post("/api/eval/token", { diet: "veg", allergens: [], city: "Pune", budget: 300, budget_inr: 500 }));
    expect(twoBudgets.status).toBe(400);
  });

  it("refuses any other allergen or budget field with 400 naming the right one", async () => {
    for (const [key, right] of [
      ["food_allergies", "allergens"],
      ["Allergens", "allergens"],
      ["allergens_list", "allergens"],
      ["budgetInr", "budget"],
      ["max_budget_inr", "budget"],
    ]) {
      const res = await evalToken(post("/api/eval/token", { diet: "veg", city: "Pune", [key]: ["peanut"] }));
      expect(res.status, key).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe("INVALID_INPUT");
      expect(body.error.message).toContain(`"${right}"`);
      expect(body.error.details).toEqual({ field: key, use: right });
    }
    // Other unknown fields are still ignored.
    expect((await evalProfile({ diet: "veg", allergens: [], city: "Pune", name: "Judge", notes: "x" })).diet).toBe("veg");
  });

  it.each([
    ["vegetarian", "veg"],
    ["Pure Veg", "veg"],
    ["non-veg", "nonveg"],
    ["Non Veg", "nonveg"],
    ["non_veg", "nonveg"],
    ["nonvegetarian", "nonveg"],
    ["non-vegetarian", "nonveg"],
    ["eggitarian", "eggetarian"],
    ["egg", "eggetarian"],
    ["JAIN", "jain"],
  ])("diet %j is stored as %j", async (diet, stored) => {
    const profile = await evalProfile({ diet, allergens: [], city: "Pune" });
    expect(profile.diet).toBe(stored);
    expect(profile.allergens).toEqual([]);
  });

  it("vegan is veg plus dairy and egg, on top of the given allergens", async () => {
    const profile = await evalProfile({ diet: "Vegan", allergens: ["peanut"], city: "Pune" });
    expect(profile.diet).toBe("veg");
    expect(profile.allergens).toEqual(["dairy", "peanut", "egg"]);

    const res = await signup(post("/api/auth/signup", newSignup({ diet: "vegan", allergens: ["soy"] })));
    expect(res.status).toBe(201);
    expect((await res.json()).user).toMatchObject({ diet: "veg", allergens: ["dairy", "soy", "egg"] });
  });

  it("keeps allergy sentences up to 200 characters, without leftover filler", async () => {
    const profile = await evalProfile({ diet: "veg", allergens: ["I'm allergic to peanuts"], city: "Pune" });
    expect(profile.allergens).toEqual(["peanut"]);
    expect(profile.other_allergens).toEqual([]);
    const long = `I am severely allergic to peanuts ${"and peanuts ".repeat(13)}`.trim();
    expect(long.length).toBeGreaterThan(60);
    expect(long.length).toBeLessThanOrEqual(200);
    expect((await evalProfile({ diet: "veg", allergens: [long], city: "Pune" })).allergens).toEqual(["peanut"]);
  });
});

describe("profile allergens and vegan", () => {
  async function newUser(): Promise<string> {
    const res = await signup(post("/api/auth/signup", newSignup({ allergens: ["peanut", "kiwi"] })));
    return (await res.json()).user.id;
  }

  it("refuses allergens: null instead of clearing every allergy; [] still clears them", async () => {
    const userId = await newUser();
    await expect(updateProfile(db, userId, { allergens: null })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(await getProfile(db, userId)).toMatchObject({ allergens: ["peanut"], other_allergens: ["kiwi"] });
    expect(await updateProfile(db, userId, { allergens: [] })).toMatchObject({ allergens: [], other_allergens: [] });
  });

  it("vegan adds dairy and egg to the saved allergens, or to the ones sent", async () => {
    const userId = await newUser();
    expect(await updateProfile(db, userId, { diet: "vegan" })).toMatchObject({
      diet: "veg",
      allergens: ["dairy", "peanut", "egg"],
      other_allergens: ["kiwi"],
    });
    expect(await updateProfile(db, userId, { diet: "vegan", allergens: ["soy"] })).toMatchObject({
      allergens: ["dairy", "soy", "egg"],
      other_allergens: [],
    });
  });
});
