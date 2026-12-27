import { describe, expect, it } from "vitest";
import {
  CANCEL_WINDOW_SECONDS,
  CITIES,
  CITY_ALIASES,
  CITY_CENTRES,
  DEFAULT_EVAL_USERS_DAILY_CAP,
  DEFAULT_GEMINI_MODEL,
  DELIVERY_AFTER_SECONDS,
  STATUS_SCHEDULE,
  readEvalUsersDailyCap,
  readLlmConfig,
} from "@/lib/config";

describe("config", () => {
  it("the shared eval-user cap is high enough that nobody can use it up before the judges", () => {
    expect(DEFAULT_EVAL_USERS_DAILY_CAP).toBe(50000);
    expect(readEvalUsersDailyCap({})).toBe(50000);
  });

  it("has a centre for each of the six cities", () => {
    expect(Object.keys(CITY_CENTRES).sort()).toEqual([...CITIES].sort());
  });

  it("maps every alias to a real city, with lowercase single-spaced keys", () => {
    for (const [alias, city] of Object.entries(CITY_ALIASES)) {
      expect(CITIES).toContain(city);
      expect(alias).toBe(alias.toLowerCase().replace(/\s+/g, " ").trim());
    }
  });

  it("the schedule starts at 0, is increasing, and ends DELIVERED at about 3 minutes", () => {
    expect(STATUS_SCHEDULE[0]).toEqual({ status: "PLACED", offsetSeconds: 0 });
    for (let i = 1; i < STATUS_SCHEDULE.length; i++) {
      expect(STATUS_SCHEDULE[i].offsetSeconds).toBeGreaterThan(STATUS_SCHEDULE[i - 1].offsetSeconds);
    }
    expect(DELIVERY_AFTER_SECONDS).toBe(180);
    expect(CANCEL_WINDOW_SECONDS).toBe(75);
  });
});

describe("readLlmConfig", () => {
  it("uses defaults when nothing is set", () => {
    expect(readLlmConfig({})).toEqual({
      model: DEFAULT_GEMINI_MODEL,
      priceInPerMillionUsd: 0.3,
      priceOutPerMillionUsd: 2.5,
      usdToInr: 85,
    });
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
  });

  it("reads the model and prices from the environment", () => {
    expect(
      readLlmConfig({
        GEMINI_MODEL: " gemini-3.1-flash-lite ",
        PRICE_IN_PER_M_USD: "0.25",
        PRICE_OUT_PER_M_USD: "1.5",
        USD_INR: "86.5",
      }),
    ).toEqual({ model: "gemini-3.1-flash-lite", priceInPerMillionUsd: 0.25, priceOutPerMillionUsd: 1.5, usdToInr: 86.5 });
  });

  it("treats blank values as unset", () => {
    expect(readLlmConfig({ GEMINI_MODEL: "  ", USD_INR: "" })).toEqual(readLlmConfig({}));
  });

  it("rejects malformed numbers instead of silently using a default", () => {
    expect(() => readLlmConfig({ PRICE_IN_PER_M_USD: "abc" })).toThrow(/PRICE_IN_PER_M_USD/);
    expect(() => readLlmConfig({ USD_INR: "-1" })).toThrow(/USD_INR/);
  });
});
