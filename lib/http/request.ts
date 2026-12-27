// Reading request input for the web routes. Query strings are text, so numbers and
// lists are converted here; anything unreadable is a 400 INVALID_INPUT (never NaN).

import { DomainError } from "@/lib/domain/errors";
import { readJson } from "./respond";

function invalid(message: string): DomainError {
  return new DomainError("INVALID_INPUT", message, "Fix the request and try again.");
}

function checkObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid("The request body must be a JSON object.");
  }
  return value as Record<string, unknown>;
}

/** The JSON body, which must be an object (not null, a list or a string). */
export async function readObject(req: Request): Promise<Record<string, unknown>> {
  return checkObject(await readJson(req));
}

/** Like readObject, but an empty body means {} (for preview and cancel). */
export async function readOptionalObject(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.trim() === "") return {};
  try {
    return checkObject(JSON.parse(text));
  } catch (err) {
    if (err instanceof DomainError) throw err;
    throw invalid("The request body must be valid JSON.");
  }
}

/** A text query value, or undefined when absent. */
export function textParam(params: URLSearchParams, name: string): string | undefined {
  return params.get(name) ?? undefined;
}

/** A number query value, or undefined when absent. "abc" or "" is a 400. */
export function numberParam(params: URLSearchParams, name: string): number | undefined {
  const text = params.get(name);
  if (text === null) return undefined;
  const value = text.trim() === "" ? NaN : Number(text);
  if (!Number.isFinite(value)) throw invalid(`${name} must be a number.`);
  return value;
}

/** "true" or "false", or undefined when absent. */
export function boolParam(params: URLSearchParams, name: string): boolean | undefined {
  const text = params.get(name);
  if (text === null) return undefined;
  if (text !== "true" && text !== "false") throw invalid(`${name} must be true or false.`);
  return text === "true";
}

/** A comma-separated list ("peanut,dairy"), or undefined when absent. */
export function listParam(params: URLSearchParams, name: string): string[] | undefined {
  const text = params.get(name);
  if (text === null) return undefined;
  return text.split(",").map((s) => s.trim()).filter((s) => s !== "");
}
