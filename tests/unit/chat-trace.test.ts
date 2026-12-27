// "What Genie did" rows, reply text and chat failures
// (components/chat/read/trace.ts, text.ts, problem.ts).
import { describe, expect, it } from "vitest";
import { chatProblem, NETWORK_TEXT, RATE_LIMITED_TEXT, replyProblem, SERVER_TEXT, TOO_LONG_TEXT } from "@/components/chat/read/problem";
import { langOf, messageText, paragraphs, runs } from "@/components/chat/read/text";
import { callLine, funnelText, traceRows } from "@/components/chat/read/trace";
import { toolCalls } from "@/components/chat/read/tools";
import {
  PAV,
  assistant,
  cartOutput,
  dish,
  menuOutput,
  placeOutput,
  previewOutput,
  refusal,
  restaurant,
  running,
  say,
  searchOutput,
  threw,
  tool,
  trackOutput,
} from "./chat-fixtures";

const rowsOf = (...parts: unknown[]) => traceRows(assistant(...parts));

describe("traceRows", () => {
  it("describes a search that found dishes", () => {
    const out = searchOutput([restaurant("R069", "Dragon Kitchen 69", [dish("D1", "Pav Bhaji", 114), dish("D2", "Vada Pav", 90)])]);
    const [row] = rowsOf(tool("search_restaurants", { veg_only: true, min_spice: 3, avoid_allergens: ["peanut"], max_total: 300 }, out));
    expect(row).toMatchObject({
      status: "ok",
      label: "Searched restaurants in Delhi",
      result: "2 dishes at 1 restaurant fit",
      call: "search_restaurants veg_only · min_spice 3 · avoid peanut · max_total 300",
    });
  });

  it("shows where a search that found nothing lost its dishes", () => {
    const out = searchOutput([], {
      funnel: { matched_query: 100, open: 100, diet_ok: 68, allergen_ok: 0, budget_ok: 0, eta_ok: 0, blocked_by: "allergen_ok" },
    });
    const [row] = rowsOf(tool("search_restaurants", { query: "momos" }, out));
    expect(row.status).toBe("block");
    expect(row.label).toBe("Searched “momos” in Delhi");
    expect(row.result).toBe("100 dishes matched · 100 open · 68 fit your diet · 0 without your allergens");
  });

  it("counts the menu dishes that fit", () => {
    const out = menuOutput("R069", "Dragon Kitchen 69", [
      { id: "D1", name: "Chilli Paneer", allowed: true },
      { id: "D2", name: "Satay", allowed: false },
    ]);
    expect(rowsOf(tool("get_menu", { restaurant_id: "R069" }, out))[0]).toMatchObject({
      label: "Opened Dragon Kitchen 69’s menu",
      result: "1 of 2 dishes fit you",
      call: "get_menu R069",
    });
  });

  it("names the dish added and the tray after it", () => {
    const [row] = rowsOf(tool("add_to_cart", { dish_id: "D1702", quantity: 1 }, cartOutput([PAV])));
    expect(row).toMatchObject({ label: "Added Pav Bhaji (Regular)", result: "Tray: 1 item, ₹114", call: "add_to_cart D1702 × 1" });
    const [removed] = rowsOf(tool("add_to_cart", { dish_id: "D1702", quantity: 0, mode: "set" }, cartOutput([])));
    expect(removed).toMatchObject({ label: "Removed a dish", result: "Tray: empty" });
  });

  it("describes the preview, the order and tracking", () => {
    const rows = rowsOf(
      tool("preview_order", {}, previewOutput("cnf_1", [PAV])),
      tool("place_order", { confirmation_id: "cnf_1" }, placeOutput("ord_ab12", [PAV])),
      tool("track_order", { order_id: "ord_ab12" }, trackOutput("ord_ab12", "OUT_FOR_DELIVERY")),
    );
    expect(rows.map((r) => r.label)).toEqual(["Prepared your order preview", "Placed your order", "Checked your order"]);
    expect(rows[0].result).toBe("₹150 total, valid for 10 minutes");
    expect(rows[1].result).toBe("ord_ab12 · ₹150 · cash on delivery");
    expect(rows[1].call).toBe("place_order");
    expect(rows[2].result).toBe("ord_ab12 · on the way");
  });

  it("says a bill above the limit needs a second yes", () => {
    const big = { dish_id: "D9", name: "Party Thali", quantity: 8, unit_price: 270 };
    expect(rowsOf(tool("preview_order", {}, previewOutput("cnf_2", [big])))[0].result).toBe(
      "₹2,298 total. Above your ₹2,000 limit, so it needs a second yes",
    );
  });

  it("shows a refusal in the user's words, never the AI's next step", () => {
    const [row] = rowsOf(tool("place_order", { confirmation_id: "cnf_1" }, refusal("SECOND_CONFIRMATION_REQUIRED")));
    expect(row).toMatchObject({ status: "block", label: "Not placed yet: needs a second yes", call: "place_order → SECOND_CONFIRMATION_REQUIRED" });
    expect(JSON.stringify(row)).not.toContain("only the AI should read");
    expect(JSON.stringify(row)).not.toContain("words for the AI");
  });

  it("has a plain row for an unknown refusal, a failed call and a running one", () => {
    const rows = rowsOf(tool("view_cart", {}, refusal("SOMETHING_NEW")), threw("get_menu"), running("search_restaurants"));
    expect(rows.map((r) => [r.status, r.label])).toEqual([
      ["block", "Not done"],
      ["block", "This step failed"],
      ["running", "Searching restaurants…"],
    ]);
  });
});

describe("callLine and funnelText", () => {
  it("puts ids first and leaves out the confirmation id", () => {
    const [call] = toolCalls(assistant(running("place_order", { confirmation_id: "cnf_123", confirm_total_inr: 2424 })));
    expect(callLine(call)).toBe("place_order confirm_total_inr 2424");
  });

  it("stops at the first step that left nothing", () => {
    expect(funnelText({ matched_query: 0, open: 0, diet_ok: 0, allergen_ok: 0, budget_ok: 0, eta_ok: 0, blocked_by: "matched_query" })).toBe(
      "0 dishes matched",
    );
  });
});

describe("text", () => {
  it("joins a message's text parts", () => {
    expect(messageText(assistant(say("Here are "), tool("view_cart", {}, cartOutput([])), say("3 picks.")))).toBe("Here are \n3 picks.");
  });

  it("splits paragraphs and bold, and never treats text as HTML", () => {
    expect(paragraphs("**Pav Bhaji** is ₹114.\n\n- Vada Pav\n- <b>x</b>")).toEqual([
      [[{ text: "Pav Bhaji", bold: true }, { text: " is ₹114.", bold: false }]],
      [[{ text: "• Vada Pav", bold: false }], [{ text: "• <b>x</b>", bold: false }]],
    ]);
    expect(runs("an **unclosed bold")).toEqual([{ text: "an **unclosed bold", bold: false }]);
  });

  it("picks the language attribute", () => {
    expect(langOf("Aaj kya khaana hai? Kuch spicy chahiye")).toBe("hi-Latn");
    expect(langOf("मुझे कुछ तीखा चाहिए")).toBe("hi");
    expect(langOf("Something spicy please")).toBe("en");
  });
});

describe("chatProblem", () => {
  const http = (statusCode: number, responseBody?: string) => Object.assign(new Error(responseBody ?? "x"), { statusCode, responseBody });

  it("is null without an error", () => {
    expect(chatProblem(undefined)).toBeNull();
  });

  it("sends an ended session to log in", () => {
    expect(chatProblem(http(401))).toEqual({ kind: "login" });
  });

  it("uses the spec's words for rate limits and server failures", () => {
    expect(chatProblem(http(429))).toEqual({ kind: "retry", text: RATE_LIMITED_TEXT });
    expect(chatProblem(http(503, "{}"))).toEqual({ kind: "retry", text: SERVER_TEXT });
  });

  it("shows the server's words for its own message limits, and offers Try again only if the wait is short", () => {
    const limited = (message: string, seconds: number) =>
      http(429, JSON.stringify({ error: { code: "RATE_LIMITED", message, next_step: "", details: { retry_after_seconds: seconds } } }));
    expect(chatProblem(limited("Please give Genie a minute.", 60))).toEqual({ kind: "retry", text: "Please give Genie a minute." });
    expect(chatProblem(limited("You have reached today's limit.", 30_000))).toEqual({ kind: "later", text: "You have reached today's limit." });
    expect(chatProblem(http(429, "<html>busy</html>"))).toEqual({ kind: "retry", text: RATE_LIMITED_TEXT });
  });

  it("offers a new chat when the server refuses this one: it is too long", () => {
    const body = JSON.stringify({ error: { code: "INVALID_INPUT", message: "messages must be a list of 1 to 200 chat messages.", next_step: "AI only" } });
    expect(chatProblem(http(400, body))).toEqual({ kind: "new-chat", text: TOO_LONG_TEXT });
  });

  it("gives a failed turn one button at most", () => {
    expect(replyProblem(null, null, false)).toBeNull();
    expect(replyProblem({ kind: "login" }, null, false)).toBeNull();
    expect(replyProblem({ kind: "retry", text: "x" }, null, false)?.button).toBe("retry");
    expect(replyProblem({ kind: "retry", text: "x" }, null, true)?.button).toBeNull(); // another message waits to be sent
    expect(replyProblem({ kind: "later", text: "x" }, null, false)?.button).toBeNull();
    expect(replyProblem({ kind: "new-chat", text: "x" }, null, false)?.button).toBe("new-chat");
  });

  it("explains a failed connection", () => {
    expect(chatProblem(new TypeError("Failed to fetch"))).toEqual({ kind: "retry", text: NETWORK_TEXT });
  });

  it("shows the route's own words for a failure mid-stream", () => {
    const text = "Genie's AI service is busy or not responding right now. Please try again in a minute.";
    expect(chatProblem(new Error(text))).toEqual({ kind: "retry", text });
  });
});
