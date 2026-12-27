// Turns errors into HTTP responses. A DomainError becomes its JSON shape with a
// matching status; anything else is a bug, so the client gets a generic 500 and
// the details go only to the server log, with database secrets removed.

import { NextResponse } from "next/server";
import { safeErrorMessage } from "@/lib/db/safe-error";
import { DomainError, isDomainError, type ErrorCode } from "@/lib/domain/errors";
import { hasNul } from "@/lib/domain/plain-text";

const STATUS_BY_CODE: Partial<Record<ErrorCode, number>> = {
  INVALID_INPUT: 400,
  UNAUTHORIZED: 401,
  INVALID_CREDENTIALS: 401,
  RESTAURANT_NOT_FOUND: 404,
  DISH_NOT_FOUND: 404,
  CONFIRMATION_NOT_FOUND: 404,
  ORDER_NOT_FOUND: 404,
  NO_ORDERS: 404,
  EMAIL_TAKEN: 409,
  RATE_LIMITED: 429,
};

/** Codes not listed are rule or state conflicts (closed restaurant, cart changed ...). */
export function statusFor(code: ErrorCode): number {
  return STATUS_BY_CODE[code] ?? 409;
}

export function errorResponse(err: unknown): NextResponse {
  if (isDomainError(err)) {
    const retryAfter = err.details?.retry_after_seconds;
    const headers = typeof retryAfter === "number" ? { "Retry-After": String(retryAfter) } : undefined;
    return NextResponse.json(err.toJSON(), { status: statusFor(err.code), headers });
  }
  console.error("Unexpected error:", safeErrorMessage(err));
  return NextResponse.json(
    { error: { code: "INTERNAL", message: "Something went wrong on our side.", next_step: "Try again shortly.", details: {} } },
    { status: 500 },
  );
}

/** The parsed JSON body. Malformed JSON is the client's mistake (400), not a 500. */
export async function readJson(req: Request): Promise<unknown> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new DomainError("INVALID_INPUT", "The request body must be valid JSON.", "Send a JSON object.");
  }
  if (hasNul(body)) throw new DomainError("INVALID_INPUT", "Text cannot contain the character U+0000.", "Fix the text and send it again.");
  return body;
}
