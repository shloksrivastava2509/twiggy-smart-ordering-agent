// The per-user message limit on POST /api/chat. The model is replaced: no model request is made.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Db } from "@/lib/db/client";
import { createToken } from "@/lib/domain/auth";
import { createTestDb, type TestDb } from "../helpers/db";
import { createUser } from "./fixtures";

const state = vi.hoisted(() => ({ db: undefined as Db | undefined, modelCalls: 0 }));
vi.mock(import("@/lib/db/client"), async (importOriginal) => ({ ...(await importOriginal()), getDb: () => state.db! }));
vi.mock(import("@/lib/genie/agent"), async (importOriginal) => ({
  ...(await importOriginal()),
  createGenieStream: (async () => {
    state.modelCalls += 1;
    return { stream: new ReadableStream({ start: (controller) => controller.close() }) };
  }) as never,
}));

import { POST } from "@/app/api/chat/route";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
}, 60_000);
afterAll(() => db.close());
afterEach(() => vi.restoreAllMocks());

async function newUser() {
  state.db = db;
  state.modelCalls = 0;
  const userId = await createUser(db);
  const cookie = `twiggy_session=${await createToken(db, userId, "session")}`;
  const body = JSON.stringify({ messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "dosa" }] }] });
  const post = (body: string) => POST(new NextRequest("http://localhost/api/chat", { method: "POST", headers: { cookie }, body }));
  const send = () => post(body);
  const say = (text: string) => post(JSON.stringify({ messages: [{ id: "1", role: "user", parts: [{ type: "text", text }] }] }));
  const setUsage = (sql: string) => db.query(`UPDATE chat_usage SET ${sql} WHERE user_id = $1`, [userId]);
  return { send, say, setUsage };
}

describe("POST /api/chat limits", () => {
  it("lets 12 messages a minute through, even sent together, then answers 429 without calling the model", async () => {
    const { send, setUsage } = await newUser();
    const answers = await Promise.all(Array.from({ length: 13 }, send));
    expect(answers.map((r) => r.status).sort()).toEqual([...Array(12).fill(200), 429]);
    expect(state.modelCalls).toBe(12);

    const refused = answers.find((r) => r.status === 429)!;
    const wait = Number(refused.headers.get("Retry-After"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(60);
    expect((await refused.json()).error).toMatchObject({ code: "RATE_LIMITED", message: expect.any(String), next_step: expect.any(String) });

    await setUsage("minute_start = now() - interval '61 seconds'");
    expect((await send()).status).toBe(200);
  });

  it("lets 200 messages a day through", async () => {
    const { send, setUsage } = await newUser();
    await send();
    await setUsage("day_count = 199, minute_start = now() - interval '1 hour'");
    expect((await send()).status).toBe(200);
    const refused = await send();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(3600);
    await setUsage("day_start = now() - interval '25 hours'");
    expect((await send()).status).toBe(200);
  });

  it("counts each user separately", async () => {
    const first = await newUser();
    await Promise.all(Array.from({ length: 13 }, first.send));
    expect((await (await newUser()).send()).status).toBe(200);
  });

  it("lets the message through, and logs it, if counting fails", async () => {
    const { send } = await newUser();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    state.db = {
      query: (text, params) =>
        text.includes("chat_usage") ? Promise.reject(new Error('relation "chat_usage" does not exist')) : db.query(text, params),
      tx: (fn) => db.tx(fn),
    };
    expect((await send()).status).toBe(200);
    expect(state.modelCalls).toBe(1);
    expect(log).toHaveBeenCalledOnce();
  });
});

describe("POST /api/chat with a price limit it cannot read", () => {
  it("asks for the amount in the user's language, without calling the model", async () => {
    const { say } = await newUser();
    const answer = await say("kuch khana hai blue moon ke andar");
    expect(answer.status).toBe(200);
    expect(await answer.text()).toContain("Aapka budget kitna hai?");
    expect(state.modelCalls).toBe(0);
  });

  it("calls the model when the amount is clear", async () => {
    const { say } = await newUser();
    await say("kuch khana hai teen sau ke andar");
    expect(state.modelCalls).toBe(1);
  });
});
