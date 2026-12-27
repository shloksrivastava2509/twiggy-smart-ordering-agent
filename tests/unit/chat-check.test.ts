// The states on /ui/chat (app/ui/chat). Each one must show what its title says, and its
// pretend server must answer in the real server's shapes.
import { describe, expect, it } from "vitest";
import { answer, changeTray, orderAt, placeOf, previewOf, streamSteps } from "@/app/ui/chat/pretend";
import { chatStates } from "@/app/ui/chat/states";
import { currentBill } from "@/components/chat/read/bill";
import { replyProblem } from "@/components/chat/read/problem";
import { refusalCode } from "@/components/chat/read/tools";
import { placeOrderOutput, previewOrderOutput, trackOrderOutput } from "@/lib/tools/schemas";

const NOW = new Date("2026-12-24T10:00:00.000Z");
const states = chatStates(NOW);
const find = (id: string) => states.find((s) => s.id === id)!;
const billOf = (id: string) => currentBill(find(id).messages, find(id).cart.items, NOW.getTime());

describe("the states on /ui/chat", () => {
  it("have different ids", () => {
    expect(new Set(states.map((s) => s.id)).size).toBe(states.length);
  });

  it.each([
    ["bill", "waiting"],
    ["limit", "waiting"],
    ["second-ask", "second-ask"],
    ["out-of-date", "out-of-date"],
    ["details-changed", "out-of-date"],
    ["expired", "expired"],
    ["refused", "refused"],
    ["new-bill-refused", "new-bill-refused"],
    ["placed", "placed"],
  ])("%s shows a bill that is %s", (id, state) => {
    expect(billOf(id)?.state).toBe(state);
  });

  it("peanut-bill ticks neither the diet nor the peanut", () => {
    expect(billOf("peanut-bill")?.checks.map((check) => check.bold)).toEqual(["Under ₹300", "Within 30 min"]);
  });

  it.each([
    ["ai-busy", "retry", null],
    ["rate-limited", "retry", null],
    ["minute-limit", "retry", null],
    ["day-limit", null, null],
    ["too-long", "new-chat", null],
    ["no-retry", null, "tray"],
    ["no-retry-order", null, "Where is my order?"],
  ])("%s offers %s", (id, button, instead) => {
    const { problem, messages } = find(id);
    const failed = replyProblem(problem, messages.at(-1)!, false)!;
    expect(failed.button).toBe(button);
    if (instead) expect(failed.instead).toContain(instead);
    else expect(failed.instead).toBeNull();
  });

  it("two-bills shows the newest one", () => {
    expect(billOf("two-bills")).toMatchObject({ confirmationId: "cnf_2", state: "waiting" });
  });
});

/** The schemas read Dates, as the domain returns them; the pretend answers hold ISO strings, as the browser gets them. */
const withDates = (value: unknown) =>
  JSON.parse(JSON.stringify(value), (_, v) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v) : v));

describe("the pretend server", () => {
  const { cart, menu } = find("bill");
  const bill = billOf("bill")!;

  it("answers in the real shapes", () => {
    expect(previewOrderOutput.parse(withDates(previewOf(cart, NOW)))).toMatchObject({ breakdown: { total: 234 } });
    expect(placeOrderOutput.parse(withDates(placeOf(bill, NOW)))).toMatchObject({ breakdown: { total: 234 } });
    expect(trackOrderOutput.parse(withDates(orderAt(cart.items, cart.restaurant!, NOW, NOW)))).toMatchObject({ status: "PLACED", can_cancel: true });
  });

  it("changes the tray and prices it", () => {
    const pav = menu.find((d) => d.item.dish_id === "D1702")!;
    const two = changeTray(cart, { dish_id: "D1702", quantity: 2, mode: "set" }, pav);
    expect(two.breakdown?.total).toBe(353);
    const none = changeTray(find("empty").cart, { dish_id: "D1702", quantity: 0, mode: "set" }, pav);
    expect(none).toMatchObject({ restaurant: null, items: [], breakdown: null });
  });

  it("refuses a bill over the limit, as the real one does", () => {
    const [call] = answer("Show me the bill", find("out-of-date").cart, null, [], NOW);
    expect(refusalCode((call as { output: unknown }).output)).toBe("BUDGET_EXCEEDED");
  });

  it.each([
    ["bill", "haan", null],
    ["bill", "yes 234", null],
    ["bill", "yes 999", "GENIE_WAIT_FOR_USER"],
    ["bill-question", "yes 234", null],
    ["limit", "yes 2424", "SECOND_CONFIRMATION_REQUIRED"],
    ["second-ask", "haan", null],
    ["second-ask", "yes 2424", null],
    ["out-of-date", "haan", "CART_CHANGED"],
    ["expired", "haan", "CONFIRMATION_EXPIRED"],
  ])("answers a yes as the real one does: %s, %j", (id, words, code) => {
    const [call] = answer(words, find(id).cart, billOf(id), [], NOW);
    expect(call.type).toBe("tool-place_order");
    expect(refusalCode((call as { output: unknown }).output)).toBe(code);
  });

  it("takes a bare yes to another question as what it is: no order", () => {
    const { cart: tray, picks } = find("bill-question");
    expect(answer("haan", tray, billOf("bill-question"), picks, NOW)[0].type).toBe("tool-search_restaurants");
  });

  it("answers anything else with picks, each time as a new tool call", () => {
    const { picks } = find("bill");
    const ids = [1, 2].map(() => (answer("kuch spicy", cart, bill, picks, NOW)[0] as { toolCallId: string }).toolCallId);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it("sends a reply step by step and ends with all of it", () => {
    const parts = answer("Show me the bill", cart, null, [], NOW);
    const steps = streamSteps(parts);
    expect(steps[0]).toHaveLength(1);
    expect(steps.at(-1)).toEqual(parts);
  });
});
