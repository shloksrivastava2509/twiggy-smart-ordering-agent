// One helper for every request the browser makes to our own API (app/api). It sends
// JSON, reads JSON, and turns every failure into an ApiError with a code, a message
// and a next step, so a screen handles errors one way.
//
// Server types are imported with `import type`, which is erased at build: no server
// code reaches the browser bundle (tests/unit/client-api.test.ts checks this).

import type { DomainError, ErrorCode } from "@/lib/domain/errors";

/** A server type as it arrives over JSON: Dates become ISO strings. */
export type Json<T> = T extends Date
  ? string
  : T extends readonly (infer Item)[]
    ? Json<Item>[]
    : T extends object
      ? { [K in keyof T]: Json<T[K]> }
      : T;

/** The error body every route sends: {error: {code, message, next_step, details}}. */
type ErrorBody = ReturnType<DomainError["toJSON"]>;

/**
 * The server's codes, plus INTERNAL (a 500, or an answer we cannot read), NETWORK (no
 * answer: offline or too slow) and ABORTED (the screen cancelled the request).
 */
export type ApiErrorCode = ErrorCode | "INTERNAL" | "NETWORK" | "ABORTED";

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly nextStep: string;
  /** The HTTP status, or 0 when no answer came. */
  readonly status: number;
  readonly details: Record<string, unknown>;

  constructor(code: ApiErrorCode, message: string, nextStep: string, status: number, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.nextStep = nextStep;
    this.status = status;
    this.details = details;
  }
}

/** Long enough for a slow phone network; short enough that a screen never waits forever. */
export const TIMEOUT_MS = 20_000;

const CHECK_CONNECTION = "Check your connection and try again.";

export type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  /** Sent as JSON. */
  body?: unknown;
  /** Lets the screen cancel the request, for example when it unmounts or starts a newer one. */
  signal?: AbortSignal;
};

/** The parsed JSON answer, or an ApiError. */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { status, ok, text } = await send(path, options);
  const data = parseJson(text);
  if (!ok) throw errorFromBody(data, status);
  if (data === undefined) throw unreadable(status);
  return data as T;
}

/** Sends the request and reads the whole answer as text, within TIMEOUT_MS. */
async function send(path: string, { method = "GET", body, signal }: RequestOptions) {
  if (signal?.aborted) throw aborted();

  // Our own controller, so the request stops on the timeout or when the screen aborts.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop);

  try {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    // The body is read inside the timeout too, so a stalled answer also ends.
    return { status: response.status, ok: response.ok, text: await response.text() };
  } catch {
    if (signal?.aborted) throw aborted();
    if (controller.signal.aborted) throw new ApiError("NETWORK", "Twiggy took too long to answer.", CHECK_CONNECTION, 0);
    throw new ApiError("NETWORK", "Could not reach Twiggy.", CHECK_CONNECTION, 0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Our error body as an ApiError. Anything else (a proxy's HTML error page) is INTERNAL. */
function errorFromBody(data: unknown, status: number): ApiError {
  const error = (data as Partial<ErrorBody> | undefined)?.error;
  if (typeof error?.code !== "string" || typeof error.message !== "string") return unreadable(status);
  const nextStep = typeof error.next_step === "string" ? error.next_step : "";
  const details = typeof error.details === "object" && error.details !== null ? error.details : {};
  // The routes send only ErrorCode values or INTERNAL (lib/http/respond.ts).
  return new ApiError(error.code as ApiErrorCode, error.message, nextStep, status, details);
}

function unreadable(status: number): ApiError {
  return new ApiError("INTERNAL", "Something went wrong on our side.", "Try again shortly.", status);
}

function aborted(): ApiError {
  return new ApiError("ABORTED", "The request was cancelled.", "", 0);
}
