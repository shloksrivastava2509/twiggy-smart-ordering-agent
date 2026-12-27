// Genie's reply language (lib/genie/language.ts) and where it is used.
import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import type { Profile } from "@/lib/domain/users";
import { startTurn } from "@/lib/genie/agent";
import { createTurnState, runGuarded } from "@/lib/genie/guards";
import { messageLanguage, replyLanguage } from "@/lib/genie/language";
import { buildSystemPrompt } from "@/lib/genie/prompt";
import { findTool } from "@/lib/tools/registry";

describe("messageLanguage", () => {
  it.each([
    // English
    ["I want something spicy under 300", "English"],
    ["order a paneer biryani for me please", "English"],
    ["Can you find a jain thali that arrives in 30 minutes?", "English"],
    ["no peanuts, I'm allergic", "English"],
    ["show me the cheapest veg option", "English"],
    ["yes but make it two", "English"],
    ["what is the status of my order", "English"],
    // Hinglish
    ["kuch spicy veg khana, 300 ke andar, no peanuts", "Hinglish"],
    ["mujhe paneer biryani chahiye", "Hinglish"],
    ["haan kar do", "Hinglish"],
    ["order kar do", "Hinglish"],
    ["ek masala dosa mangwa do", "Hinglish"],
    ["mujhe something spicy chahiye under 300", "Hinglish"],
    ["bhai jaldi bhej do", "Hinglish"],
    ["I want kuch spicy", "Hinglish"],
    // Hindi
    ["मुझे पनीर बिरयानी चाहिए", "Hindi"],
    ["हाँ", "Hindi"],
    ["मुझे paneer biryani चाहिए", "Hindi"],
    ["३०० के अंदर कुछ तीखा", "Hindi"],
  ])("%j is %s", (text, language) => expect(messageLanguage(text)).toBe(language));

  it.each(["yes", "ok", "2", "paneer biryani", "jain veg thali", "D0001", "👍", "Masala Dosa!", "no"])(
    "%j shows no language",
    (text) => expect(messageLanguage(text)).toBeNull(),
  );
});

describe("replyLanguage", () => {
  it("is English by default", () => {
    expect(replyLanguage([])).toBe("English");
    expect(replyLanguage(["paneer biryani", "ok"])).toBe("English");
  });

  it("keeps the previous language through short neutral messages", () => {
    expect(replyLanguage(["mujhe biryani chahiye", "2", "yes"])).toBe("Hinglish");
    expect(replyLanguage(["I want a biryani", "paneer biryani", "ok"])).toBe("English");
    expect(replyLanguage(["मुझे बिरयानी चाहिए", "ok"])).toBe("Hindi");
  });

  it("switches when the user switches in the middle of a chat", () => {
    const chat = ["I want something spicy", "the first one", "acha, isko do kar do", "yes"];
    expect(replyLanguage(chat)).toBe("Hinglish");
    expect(replyLanguage([...chat, "actually please show me desserts instead"])).toBe("English");
    expect(replyLanguage([...chat, "मीठा दिखाओ"])).toBe("Hindi");
  });
});

// ---- Where the language is used ----

const user = (text: string, id: string): UIMessage => ({ id, role: "user", parts: [{ type: "text", text }] });
const assistant = (text: string, id: string): UIMessage => ({ id, role: "assistant", parts: [{ type: "text", text }] });

const PROFILE = {
  name: "T", city: "Bengaluru", diet: "nonveg", allergens: [], other_allergens: [], budget_inr: 2000,
  eta_cap_minutes: 30, address_line: "12 MG Road", food_notes: null,
} as unknown as Profile;
const NO_LIMITS = { allergens: [], diet: null, budget: null, maxEtaMinutes: null };

describe("the reply language in the turn, prompt and refusals", () => {
  it("startTurn reads it from the user's messages only", () => {
    const { state } = startTurn([user("mujhe biryani chahiye", "1"), assistant("Here you go, in English.", "2"), user("ok", "3")]);
    expect(state.language).toBe("Hinglish");
  });

  it("the prompt ends with the language and its one confirmation question", () => {
    const english = buildSystemPrompt({ profile: PROFILE, usual: null, limits: NO_LIMITS, language: "English" });
    expect(english).toMatch(/Reply in: English\.[^\n]*\nConfirmation question: "Shall I place the order\?"$/);
    expect(english).not.toContain("Order kar doon");

    const hindi = buildSystemPrompt({ profile: PROFILE, usual: null, limits: NO_LIMITS, language: "Hindi" });
    expect(hindi).toContain('Confirmation question: "ऑर्डर कर दूँ?"');
    expect(hindi).not.toContain("Shall I place");
  });

  it("a guard refusal asks the confirmation question in the reply language", async () => {
    const place = findTool("place_order");
    expect(place).toBeDefined();
    const ctx = { db: {} as Db, userId: "00000000-0000-4000-8000-000000000001" };
    const reply = await runGuarded(place!, ctx, { confirmation_id: "cnf_x" }, createTurnState("make it two", NO_LIMITS, "Hinglish"));
    const nextStep = (reply.error as { next_step: string }).next_step;
    expect(nextStep).toContain('"Order kar doon?"');
    expect(nextStep).not.toContain("Shall I place");
  });
});
