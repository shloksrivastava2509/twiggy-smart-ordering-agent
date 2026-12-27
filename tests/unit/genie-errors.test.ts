// What the user sees when Gemini fails (describeGenieError in lib/genie/agent.ts).
import { APICallError, RetryError, StreamProviderError } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { describeGenieError } from "@/lib/genie/agent";

const apiError = (statusCode: number) =>
  new APICallError({ message: `HTTP ${statusCode}`, url: "https://example.invalid", requestBodyValues: {}, statusCode });

describe("describeGenieError", () => {
  afterEach(() => vi.restoreAllMocks());

  it("names the rate limit for a 429, also after the retries ran out", () => {
    expect(describeGenieError(apiError(429))).toMatch(/rate limit/);
    const retried = new RetryError({ message: "failed after 3 attempts", reason: "maxRetriesExceeded", errors: [apiError(429)] });
    expect(describeGenieError(retried)).toMatch(/rate limit/);
  });

  it("says the AI service is busy for a 503 before or during the reply", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(describeGenieError(apiError(503))).toMatch(/busy or not responding/);
    const midStream = new StreamProviderError({ message: "high demand", statusCode: 503, isRetryable: true });
    expect(describeGenieError(midStream)).toMatch(/busy or not responding/);
  });

  it("gives a generic message for our own bugs, and logs them", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(describeGenieError(new Error("boom"))).toBe("Something went wrong on our side. Please try again.");
    expect(log).toHaveBeenCalled();
  });
});
