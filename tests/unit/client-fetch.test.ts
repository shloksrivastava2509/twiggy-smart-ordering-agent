// The browser's fetch helper (lib/client/fetch.ts), with a fake fetch: every failure
// must come out as an ApiError with a code, a message and a next step.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch, TIMEOUT_MS } from "@/lib/client/fetch";

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function fakeFetch(handler: Handler) {
  const mock = vi.fn(async (url: string, init: RequestInit) => handler(url, init));
  vi.stubGlobal("fetch", mock);
  return mock;
}

/** Like a real fetch that gets no answer: it rejects only when its signal aborts. */
function silentFetch() {
  return fakeFetch(
    (_, init) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
      }),
  );
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** The ApiError a call rejects with. */
async function failure(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("apiFetch: answers", () => {
  it("returns the parsed JSON of a successful answer", async () => {
    fakeFetch(() => json({ user: { id: "u1" } }));
    await expect(apiFetch("/api/profile")).resolves.toEqual({ user: { id: "u1" } });
  });

  it("sends GET with no body by default, and JSON with a content type when there is a body", async () => {
    const mock = fakeFetch(() => json({ ok: true }));
    await apiFetch("/api/profile");
    await apiFetch("/api/profile", { method: "PATCH", body: { budget_inr: 500 } });
    const [getUrl, getInit] = mock.mock.calls[0];
    const [, patchInit] = mock.mock.calls[1];
    expect(getUrl).toBe("/api/profile");
    expect(getInit).toMatchObject({ method: "GET", body: undefined, headers: undefined });
    expect(patchInit).toMatchObject({
      method: "PATCH",
      body: '{"budget_inr":500}',
      headers: { "Content-Type": "application/json" },
    });
  });

  it("turns our error body into an ApiError with code, message, next step, details and status", async () => {
    fakeFetch(() =>
      json(
        {
          error: {
            code: "EMAIL_TAKEN",
            message: "An account with this email already exists.",
            next_step: "Log in instead.",
            details: { field: "email" },
          },
        },
        409,
      ),
    );
    const error = await failure(apiFetch("/api/auth/signup", { method: "POST", body: {} }));
    expect(error).toMatchObject({
      code: "EMAIL_TAKEN",
      message: "An account with this email already exists.",
      nextStep: "Log in instead.",
      details: { field: "email" },
      status: 409,
    });
  });

  it("keeps the server's 500 body as INTERNAL", async () => {
    fakeFetch(() =>
      json({ error: { code: "INTERNAL", message: "Something went wrong on our side.", next_step: "Try again shortly.", details: {} } }, 500),
    );
    expect(await failure(apiFetch("/api/cart"))).toMatchObject({ code: "INTERNAL", status: 500 });
  });

  it("makes an error answer that is not our body (a proxy's HTML page) INTERNAL, with its status", async () => {
    fakeFetch(() => new Response("<html>504 Gateway Timeout</html>", { status: 504 }));
    expect(await failure(apiFetch("/api/cart"))).toMatchObject({
      code: "INTERNAL",
      message: "Something went wrong on our side.",
      nextStep: "Try again shortly.",
      status: 504,
    });
  });

  it("treats an error body with missing fields as unreadable", async () => {
    fakeFetch(() => json({ error: "nope" }, 400));
    expect((await failure(apiFetch("/api/cart"))).code).toBe("INTERNAL");
  });

  it("fills a missing next step and details with empty values", async () => {
    fakeFetch(() => json({ error: { code: "UNAUTHORIZED", message: "You are not logged in." } }, 401));
    expect(await failure(apiFetch("/api/cart"))).toMatchObject({ code: "UNAUTHORIZED", nextStep: "", details: {} });
  });

  it("makes a successful answer that is not JSON INTERNAL", async () => {
    fakeFetch(() => new Response("not json", { status: 200 }));
    expect(await failure(apiFetch("/api/cart"))).toMatchObject({ code: "INTERNAL", status: 200 });
  });
});

describe("apiFetch: no answer", () => {
  it("makes a network failure NETWORK, with status 0", async () => {
    fakeFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await failure(apiFetch("/api/cart"))).toMatchObject({
      code: "NETWORK",
      message: "Could not reach Twiggy.",
      nextStep: "Check your connection and try again.",
      status: 0,
    });
  });

  it("gives up after the timeout with NETWORK", async () => {
    vi.useFakeTimers();
    silentFetch();
    const result = failure(apiFetch("/api/cart"));
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    expect(await result).toMatchObject({ code: "NETWORK", message: "Twiggy took too long to answer." });
  });

  it("does not time out before the limit", async () => {
    vi.useFakeTimers();
    silentFetch();
    let settled = false;
    const result = apiFetch("/api/cart").catch(() => (settled = true));
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(settled).toBe(true);
  });

  it("makes a request the screen cancels ABORTED", async () => {
    silentFetch();
    const controller = new AbortController();
    const result = failure(apiFetch("/api/cart", { signal: controller.signal }));
    controller.abort();
    expect(await result).toMatchObject({ code: "ABORTED", status: 0 });
  });

  it("does not send at all if the signal is already aborted", async () => {
    const mock = fakeFetch(() => json({}));
    const controller = new AbortController();
    controller.abort();
    expect((await failure(apiFetch("/api/cart", { signal: controller.signal }))).code).toBe("ABORTED");
    expect(mock).not.toHaveBeenCalled();
  });

  it("clears its timer after an answer, so no timeout fires later", async () => {
    vi.useFakeTimers();
    fakeFetch(() => json({ ok: true }));
    await apiFetch("/api/cart");
    expect(vi.getTimerCount()).toBe(0);
  });
});
