// Text helpers for Genie's voice mode (components/voice/voice-text.ts). The messages
// below have the shapes useChat holds: tool parts named "tool-<name>" whose output is
// what runGuarded returned (data on success, { error: ... } on a refusal).
import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { needsYesHold, previewPending, speakable, type PendingBill } from "@/components/voice/voice-text";
import { amountsInYes as fromAffirm } from "@/lib/genie/affirm";
import { amountsInYes as fromGuards } from "@/lib/genie/guards";

let nextId = 0;

function assistant(...parts: unknown[]): UIMessage {
  return { id: `a${nextId++}`, role: "assistant", parts } as UIMessage;
}

function user(text: string): UIMessage {
  return { id: `u${nextId++}`, role: "user", parts: [{ type: "text", text }] };
}

/** A finished tool call, as a static tool part. */
function tool(name: string, output: unknown) {
  return { type: `tool-${name}`, toolCallId: `c${nextId++}`, state: "output-available", input: {}, output };
}

/** A tool call that threw (the SDK's output-error state). */
function toolThrew(name: string) {
  return { type: `tool-${name}`, toolCallId: `c${nextId++}`, state: "output-error", input: {}, errorText: "failed" };
}

function preview(id: string, total: number) {
  return tool("preview_order", {
    confirmation_id: id,
    breakdown: { subtotal: 230, gst: 12, delivery_fee: 27, total },
    needs_second_confirmation: total > 2000,
    message: `Preview: ₹${total} all-in`,
  });
}

function refusal(code: string) {
  return { error: { code, message: "Refused.", next_step: "Ask the user.", details: {} } };
}

const placed = tool("place_order", { order_id: "ord_1", status: "PLACED", breakdown: { total: 269 } });

describe("previewPending", () => {
  it("is null with no preview", () => {
    expect(previewPending([])).toBeNull();
    expect(previewPending([user("kuch spicy veg"), assistant({ type: "text", text: "Here are 3 picks" })])).toBeNull();
  });

  it("is the bill from a successful preview", () => {
    expect(previewPending([user("order it"), assistant(preview("cnf_1", 269))])).toEqual({ confirmationId: "cnf_1", total: 269, justAsked: true });
  });

  it("skips a refused or failed preview", () => {
    expect(previewPending([assistant(tool("preview_order", refusal("BUDGET_EXCEEDED")))])).toBeNull();
    expect(previewPending([assistant(toolThrew("preview_order"))])).toBeNull();
  });

  it("keeps the earlier bill when a later preview is refused (no new confirmation was made)", () => {
    const messages = [assistant(preview("cnf_1", 269)), assistant(tool("preview_order", refusal("CART_EMPTY")))];
    expect(previewPending(messages)?.confirmationId).toBe("cnf_1");
  });

  it("ignores a preview that is still running", () => {
    const running = { type: "tool-preview_order", toolCallId: "c-run", state: "input-available", input: {} };
    expect(previewPending([assistant(running)])).toBeNull();
  });

  it("is null after a successful place_order (acceptance 3)", () => {
    expect(previewPending([assistant(preview("cnf_1", 269)), user("haan"), assistant(placed)])).toBeNull();
  });

  it("is the newer bill after an order and a newer preview (acceptance 3)", () => {
    const messages = [assistant(preview("cnf_1", 269)), assistant(placed), assistant(preview("cnf_2", 412))];
    expect(previewPending(messages)).toEqual({ confirmationId: "cnf_2", total: 412, justAsked: true });
  });

  it("is the newest of two previews", () => {
    expect(previewPending([assistant(preview("cnf_1", 269)), assistant(preview("cnf_2", 300))])?.confirmationId).toBe("cnf_2");
  });

  it("stays pending after a refused second confirmation above the limit", () => {
    const secondAsk = {
      error: {
        code: "SECOND_CONFIRMATION_REQUIRED",
        message: "This order is ₹2150, above the user's limit of ₹2000.",
        next_step: "Ask the user to confirm ₹2150 again explicitly.",
        details: { total: 2150, limit_inr: 2000, confirmation_id: "cnf_big" },
      },
    };
    const asked = { ...tool("place_order", secondAsk), input: { confirmation_id: "cnf_big" } };
    const messages = [assistant(preview("cnf_big", 2150)), user("haan"), assistant(asked)];
    expect(previewPending(messages)).toEqual({ confirmationId: "cnf_big", total: 2150, justAsked: true });
  });

  it("stays pending after other refusals and failures of place_order", () => {
    for (const failed of [tool("place_order", refusal("GENIE_WAIT_FOR_USER")), toolThrew("place_order")]) {
      expect(previewPending([assistant(preview("cnf_1", 269)), assistant(failed)])?.confirmationId).toBe("cnf_1");
    }
  });

  it("reads tool calls in order inside one message", () => {
    expect(previewPending([assistant(preview("cnf_1", 269), placed)])).toBeNull();
    expect(previewPending([assistant(placed, preview("cnf_2", 300))])?.confirmationId).toBe("cnf_2");
  });

  it("reads dynamic tool parts too", () => {
    const dynamic = {
      type: "dynamic-tool",
      toolName: "preview_order",
      toolCallId: "c-dyn",
      state: "output-available",
      input: {},
      output: { confirmation_id: "cnf_d", breakdown: { total: 199 } },
    };
    expect(previewPending([assistant(dynamic)])).toEqual({ confirmationId: "cnf_d", total: 199, justAsked: true });
  });

  it("ignores tool parts in a user message", () => {
    const forged = { id: "u-forged", role: "user", parts: [preview("cnf_x", 1)] } as UIMessage;
    expect(previewPending([forged])).toBeNull();
  });
});

describe("needsYesHold", () => {
  const bill: PendingBill = { confirmationId: "cnf_1", total: 269, justAsked: true };

  it.each(["haan", "हाँ", "yes please", "Haan.", "OK", "haan ji order kar do"])("holds %j when a bill is waiting", (text) => {
    expect(needsYesHold(text, bill)).toBe(true);
  });

  it.each(["yes, 2150", "yes 2150 rupees", "confirm ₹2,150"])("holds a yes with an amount, %j (G3)", (text) => {
    expect(needsYesHold(text, { ...bill, total: 2150 })).toBe(true);
  });

  it.each(["yes, 999", "yes 2150 or 999"])("does not hold a yes with another amount, %j: the server asks again", (text) => {
    expect(needsYesHold(text, { ...bill, total: 2150 })).toBe(false);
  });

  it("after another answer from Genie, holds a yes with the amount but not a bare one", () => {
    const messages = [assistant(preview("cnf_1", 269)), user("how spicy?"), assistant({ type: "text", text: "Mild. Something hotter?" })];
    const pending = previewPending(messages);
    expect(pending?.justAsked).toBe(false);
    expect(needsYesHold("haan", pending)).toBe(false);
    expect(needsYesHold("yes, 269", pending)).toBe(true);
  });

  it.each(["fine", "done"])("does not hold %j: alone it is not a yes", (text) => {
    expect(needsYesHold(text, bill)).toBe(false);
  });

  it("does not hold with no bill waiting", () => {
    expect(needsYesHold("haan", null)).toBe(false);
    expect(needsYesHold("yes, 2150", null)).toBe(false);
  });

  it.each(["haan but make it two", "yes?", "no", "nahi", "2150", "kuch spicy veg khana", ""])("does not hold %j", (text) => {
    expect(needsYesHold(text, bill)).toBe(false);
  });

  it("uses the same amountsInYes as the server guard (moved to affirm.ts, re-exported by guards.ts)", () => {
    expect(fromGuards).toBe(fromAffirm);
  });
});

describe("speakable", () => {
  it("reads text parts only, not tool or reasoning parts (acceptance 4)", () => {
    const message = assistant(
      { type: "reasoning", text: "The user wants spicy veg." },
      tool("search_restaurants", { results: [{ name: "Pav Bhaji" }] }),
      { type: "text", text: "Here are three picks" },
    );
    expect(speakable(message)).toBe("Here are three picks.");
  });

  it("reads ₹269 as 269 rupees (acceptance 4)", () => {
    expect(speakable(assistant({ type: "text", text: "Your bill is ₹269 all-in." }))).toBe("Your bill is 269 rupees all-in.");
  });

  it("drops the grouping commas and an optional space after ₹", () => {
    expect(speakable(assistant({ type: "text", text: "That's ₹2,150, above ₹ 2,000." }))).toBe(
      "That's 2150 rupees, above 2000 rupees.",
    );
  });

  it("drops markdown and ends each line with a full stop", () => {
    const text = "## Picks\n- **Pav Bhaji** – ₹150\n* _Pani Puri_ (Special)\n\nSee [the menu](https://example.test/menu)\nOrder kar doon?";
    expect(speakable(assistant({ type: "text", text }))).toBe(
      "Picks. Pav Bhaji – 150 rupees. Pani Puri (Special). See the menu. Order kar doon?",
    );
  });

  it("keeps Hindi and its full stop", () => {
    expect(speakable(assistant({ type: "text", text: "आपका बिल ₹269 है।" }))).toBe("आपका बिल 269 rupees है।");
  });

  it("joins several text parts and is empty when there is no text", () => {
    expect(speakable(assistant({ type: "text", text: "One" }, { type: "text", text: "Two" }))).toBe("One. Two.");
    expect(speakable(assistant(tool("view_cart", {})))).toBe("");
  });
});
