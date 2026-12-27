// The data blocks in Genie's system prompt (lib/genie/prompt.ts).
import { describe, expect, it } from "vitest";
import type { Profile } from "@/lib/domain/users";
import { buildSystemPrompt } from "@/lib/genie/prompt";
import type { SessionLimits } from "@/lib/genie/session";

function profile(etaCap: number | null): Profile {
  return {
    name: "T", city: "Mumbai", diet: "veg", allergens: [], other_allergens: [], budget_inr: 2000,
    eta_cap_minutes: etaCap, address_line: null, food_notes: null,
  } as unknown as Profile;
}

const limits = (maxEtaMinutes: number | null): SessionLimits => ({ allergens: [], diet: null, budget: null, maxEtaMinutes });

function timeLimit(prompt: string): number {
  return Number(/"delivery_time_limit_minutes": (\d+)/.exec(prompt)?.[1]);
}

describe("the delivery time limit the model compares options with", () => {
  it.each([
    ["a limit stated in chat", 20, 45, 20],
    ["the profile's cap", null, 45, 45],
    ["the default when there is neither", null, null, 30],
  ])("is %s", (_, chat, cap, expected) => {
    const prompt = buildSystemPrompt({ profile: profile(cap), usual: null, limits: limits(chat), language: "English" });
    expect(timeLimit(prompt)).toBe(expected);
  });

  it("tells the model never to suggest dropping an allergy", () => {
    const prompt = buildSystemPrompt({ profile: profile(null), usual: null, limits: limits(null), language: "English" });
    expect(prompt).toContain("Never offer or suggest removing an allergy or loosening the diet");
  });

  it("tells the model to quote options with the all-in price", () => {
    const prompt = buildSystemPrompt({ profile: profile(null), usual: null, limits: limits(null), language: "English" });
    expect(prompt).toContain('"₹<single_unit_total> all-in"');
  });
});
