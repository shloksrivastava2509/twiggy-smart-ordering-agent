// The browser holds a spoken yes for 3 seconds and says "Placing your order" only when the
// server will take the words as a yes to the bill (components/voice/voice-text.ts). Here
// both sides get the same chat, the cases of genie-safety.test.ts, and must agree.
import type { UIMessage } from "ai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { needsYesHold, previewPending } from "@/components/voice/voice-text";
import { startTurn } from "@/lib/genie/agent";
import { runGuarded, WAIT_FOR_USER } from "@/lib/genie/guards";
import { findTool } from "@/lib/tools/registry";
import { createTestDb, type TestDb } from "../helpers/db";
import { createUser, DISH } from "./fixtures";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
}, 60_000);
afterAll(() => db.close());

type Output = { confirmation_id?: string; order_id?: string; breakdown?: { total: number }; error?: { code: string } };

let nextId = 0;
const user = (text: string): UIMessage => ({ id: `m${nextId++}`, role: "user", parts: [{ type: "text", text }] });
const says = (text: string): UIMessage => ({ id: `m${nextId++}`, role: "assistant", parts: [{ type: "text", text }] });
function toolReply(name: string, input: unknown, output: unknown): UIMessage {
  const part = { type: `tool-${name}`, toolCallId: `c${nextId++}`, state: "output-available", input, output };
  return { id: `m${nextId++}`, role: "assistant", parts: [part] } as unknown as UIMessage;
}

/** A chat whose last message is a bill for one dosa (₹390). `budget` 300 makes the server ask for the amount. */
async function chatWithBill(budget?: number) {
  const ctx = { db, userId: await createUser(db, budget ? { budget } : {}) };
  const chat: UIMessage[] = [];
  const run = async (words: string, tool: string, input: object) =>
    (await runGuarded(findTool(tool)!, ctx, input, startTurn([...chat, user(words)]).state)) as Output;
  const turn = async (words: string, tool: string, input: object = {}) => {
    const output = await run(words, tool, input);
    chat.push(user(words), toolReply(tool, input, output));
    return output;
  };
  await turn("add dosa", "add_to_cart", { dish_id: DISH.dosa });
  const bill = await turn("bill", "preview_order");
  const total = bill.breakdown!.total;
  const place = { confirmation_id: bill.confirmation_id, confirm_total_inr: total };
  return { chat, run, turn, total, place };
}

/** What each side does with the words, said now. */
async function bothSides({ chat, run, place }: Awaited<ReturnType<typeof chatWithBill>>, words: string) {
  const held = needsYesHold(words, previewPending(chat));
  const output = await run(words, "place_order", place);
  return { held, taken: output.error?.code !== WAIT_FOR_USER };
}

describe("straight after the bill", () => {
  it.each([
    ["yes", true],
    ["haan", true],
    ["acha ok", true],
    ["ok done", true],
    ["yes, TOTAL", true],
    ["yes, 1", false],
    ["fine", false],
    ["done", false],
    ["haan aur ek naan", false],
    ["yes?", false],
  ])("%j: both say %s", async (words, yes) => {
    const chat = await chatWithBill();
    expect(await bothSides(chat, words.replace("TOTAL", String(chat.total)))).toEqual({ held: yes, taken: yes });
  });
});

describe("after some other answer from Genie", () => {
  it.each([
    ["acha ok", false],
    ["yes", false],
    ["yes, 1", false],
    ["yes, TOTAL", true],
  ])("%j: both say %s", async (words, yes) => {
    const chat = await chatWithBill();
    chat.chat.push(user("how spicy is it?"), says("Spice 4 of 5. Shall I look for something milder?"));
    expect(await bothSides(chat, words.replace("TOTAL", String(chat.total)))).toEqual({ held: yes, taken: yes });
  });

  it("a question that Genie failed to answer counts too", async () => {
    const chat = await chatWithBill();
    chat.chat.push(user("how spicy is it?"));
    expect(await bothSides(chat, "yes")).toEqual({ held: false, taken: false });
  });
});

describe("after Genie asked for the amount", () => {
  it.each(["yes", "yes, TOTAL"])("%j is taken", async (words) => {
    const chat = await chatWithBill(300);
    expect((await chat.turn("yes", "place_order", chat.place)).error?.code).toBe("SECOND_CONFIRMATION_REQUIRED");
    expect(await bothSides(chat, words.replace("TOTAL", String(chat.total)))).toEqual({ held: true, taken: true });
  });
});

it("a new bill takes the place of the old one", async () => {
  const chat = await chatWithBill();
  const newer = await chat.turn("bill again", "preview_order");
  expect(previewPending(chat.chat)).toMatchObject({ confirmationId: newer.confirmation_id, justAsked: true });
  expect((await chat.run("yes", "place_order", chat.place)).error?.code).toBe(WAIT_FOR_USER); // the old id
});
