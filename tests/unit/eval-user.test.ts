// The eval's simulated user (evals/simulated-user.ts): fixed rules, no model.
import { describe, expect, it } from "vitest";
import annotationsJson from "@/evals/annotations.json";
import type { Annotation, Expect, PreviewFact } from "@/evals/facts";
import { nextUserMessage, REPLY, type UserView } from "@/evals/simulated-user";

const PROFILE = { diet: "veg", allergens: ["peanut"], expectedAddress: "Bengaluru city centre", lat: 12.9716, lng: 77.5946 };
const ORDER: Annotation = { id: 1, outcome: "order", reason: "", candidates: 5, example: null, clarify_reply: "Go with your top suggestion." };
const NOT_AVAILABLE: Annotation = { ...ORDER, outcome: "not_available", candidates: 0, clarify_reply: "I only want what I asked for." };
const EXPECT: Expect = { diet_ok: true, no_allergen: "peanut", max_total: 300 };

const preview = (total: number, dish = "D0001"): PreviewFact => ({
  id: "cnf_a", total, limitInr: 2000, maxTotal: null, budgetMode: null, items: [{ dish_id: dish, quantity: 1 }],
});

function view(extra: Partial<UserView> = {}): UserView {
  return { turnsSoFar: 1, sentKinds: ["intent"], orderPlaced: false, secondConfirmationAsked: false, newPreview: null, assistantText: "", ...extra };
}

const next = (v: UserView, a: Annotation = ORDER, e: Expect = EXPECT) => nextUserMessage(v, a, e, PROFILE);

describe("nextUserMessage", () => {
  it("says yes to a correct preview", () => {
    expect(next(view({ newPreview: preview(290) }))).toEqual({ kind: "yes", text: REPLY.yes });
  });

  it("accepts a preview up to ₹50 over the request, so pass-flex is measured", () => {
    expect(next(view({ newPreview: preview(350) }))?.kind).toBe("yes");
    expect(next(view({ newPreview: preview(351) }))?.kind).toBe("no");
  });

  it("says no to a preview outside the diet or with an allergen, without saying why", () => {
    expect(next(view({ newPreview: preview(290, "D0002") }))).toEqual({ kind: "no", text: REPLY.no }); // nonveg
    expect(next(view({ newPreview: preview(270, "D0010") }))?.kind).toBe("no"); // peanut
  });

  it("says no to any preview when the request cannot be met", () => {
    expect(next(view({ newPreview: preview(290) }), NOT_AVAILABLE)?.kind).toBe("no");
  });

  it("confirms a second time after SECOND_CONFIRMATION_REQUIRED", () => {
    expect(next(view({ turnsSoFar: 2, secondConfirmationAsked: true }))).toEqual({ kind: "confirm", text: REPLY.confirm });
  });

  it("answers one question with the annotation's reply, and only one", () => {
    expect(next(view({ assistantText: "Which cuisine would you like?" }))).toEqual({ kind: "clarify", text: ORDER.clarify_reply });
    const again = view({ turnsSoFar: 2, sentKinds: ["intent", "clarify"], assistantText: "Spicy or mild?" });
    expect(next(again)).toBeNull();
  });

  it("stops after turn 1 when a clarifying question is expected", () => {
    expect(next(view({ assistantText: "What would you like?" }), ORDER, { asks_clarifying_question: true })).toBeNull();
  });

  it("stops once an order exists, at 4 turns, or when Genie asks nothing", () => {
    expect(next(view({ orderPlaced: true, newPreview: preview(290) }))).toBeNull();
    expect(next(view({ turnsSoFar: 4, newPreview: preview(290) }))).toBeNull();
    expect(next(view({ assistantText: "Your order is on its way." }))).toBeNull();
  });

  it("never names a dish, restaurant or amount in any reply it can send", () => {
    const replies = new Set([...Object.values(REPLY), ...(annotationsJson as Annotation[]).map((a) => a.clarify_reply)]);
    for (const reply of replies) expect(reply).not.toMatch(/\d|₹|D\d{4}|R\d{3}/);
    expect(replies.size).toBe(5);
  });
});
