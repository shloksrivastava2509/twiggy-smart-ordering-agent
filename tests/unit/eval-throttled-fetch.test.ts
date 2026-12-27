// The eval's throttled fetch (lib/genie/throttled-fetch.ts), with a fake fetch and
// a fake clock: no network and no real waiting.
import { describe, expect, it } from "vitest";
import { createThrottledFetch, EvalStop, statedRetryDelayMs, type ThrottleOptions } from "@/lib/genie/throttled-fetch";

const RATE_LIMIT_BODY = JSON.stringify({
  error: {
    code: 429,
    status: "RESOURCE_EXHAUSTED",
    details: [
      { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" }] },
      { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "7s" },
    ],
  },
});
const DAILY_BODY = RATE_LIMIT_BODY.replace("PerMinute", "PerDay");

/** A fake clock, a log of waits, and a fetch that answers from a list. */
function setup(answers: (() => Response)[], options: Partial<ThrottleOptions> = {}) {
  let clock = 1_000_000;
  const waits: number[] = [];
  const calledAt: number[] = [];
  const throttle = createThrottledFetch({
    rpm: 12,
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
    baseFetch: async () => {
      calledAt.push(clock);
      const next = answers.shift();
      if (!next) throw new Error("no more answers");
      return next();
    },
    ...options,
  });
  return { throttle, waits, calledAt };
}

const ok = () => new Response("{}", { status: 200 });
const status = (code: number, body = "{}", headers: Record<string, string> = {}) => () => new Response(body, { status: code, headers });

describe("createThrottledFetch", () => {
  it("starts requests at least 60000 / rpm ms apart", async () => {
    const { throttle, calledAt } = setup([ok, ok, ok]);
    for (let i = 0; i < 3; i++) await throttle.fetch("https://model.test");
    expect(calledAt[1] - calledAt[0]).toBe(5000);
    expect(calledAt[2] - calledAt[1]).toBe(5000);
    expect(throttle.stats()).toEqual({ requests: 3, retries: 0, waitedMs: 10000, stopReason: null });
  });

  it("waits out a 429 for the delay Gemini states, then returns the retry's answer", async () => {
    const { throttle, calledAt } = setup([status(429, RATE_LIMIT_BODY), ok]);
    const response = await throttle.fetch("https://model.test");
    expect(response.status).toBe(200);
    expect(calledAt[1] - calledAt[0]).toBe(7000);
    expect(throttle.stats()).toMatchObject({ requests: 2, retries: 1 });
  });

  it("honours Retry-After and backs off exponentially on 503", async () => {
    // rpm 60 (1 s apart), so the backoff is longer than the spacing and shows.
    const { throttle, calledAt } = setup([status(503, "{}", { "retry-after": "1" }), status(503), status(503), ok], { rpm: 60 });
    const response = await throttle.fetch("https://model.test");
    expect(response.status).toBe(200);
    // Backoff 2 s, 4 s, 8 s: each is longer than the stated 1 s.
    expect([calledAt[1] - calledAt[0], calledAt[2] - calledAt[1], calledAt[3] - calledAt[2]]).toEqual([2000, 4000, 8000]);
  });

  it("gives the error back to the caller after maxRetries", async () => {
    const { throttle } = setup([status(429), status(429), status(429)], { maxRetries: 2 });
    const response = await throttle.fetch("https://model.test");
    expect(response.status).toBe(429);
    expect(throttle.stats()).toMatchObject({ requests: 3, retries: 2, stopReason: null });
  });

  it("stops the run on a daily-quota 429, and every later call stops too", async () => {
    const { throttle } = setup([status(429, DAILY_BODY), ok]);
    await expect(throttle.fetch("https://model.test")).rejects.toBeInstanceOf(EvalStop);
    await expect(throttle.fetch("https://model.test")).rejects.toBeInstanceOf(EvalStop);
    expect(throttle.stats().requests).toBe(1);
    expect(throttle.stats().stopReason).toMatch(/daily quota/);
  });

  it("stops after maxRequests, retries included", async () => {
    const { throttle } = setup([status(429, RATE_LIMIT_BODY), ok, ok], { maxRequests: 2 });
    await throttle.fetch("https://model.test");
    await expect(throttle.fetch("https://model.test")).rejects.toBeInstanceOf(EvalStop);
    expect(throttle.stats()).toMatchObject({ requests: 2, stopReason: expect.stringMatching(/limit of 2/) });
  });
});

describe("statedRetryDelayMs", () => {
  it("reads Retry-After seconds, then Gemini's retryDelay, else null", () => {
    expect(statedRetryDelayMs(new Headers({ "retry-after": "3" }), "")).toBe(3000);
    expect(statedRetryDelayMs(new Headers(), '{"retryDelay": "12.5s"}')).toBe(12500);
    expect(statedRetryDelayMs(new Headers(), "{}")).toBeNull();
  });
});
