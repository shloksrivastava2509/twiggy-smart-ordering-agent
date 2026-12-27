import type { Db } from "@/lib/db/client";
import type { DomainError } from "./errors";

/**
 * What every domain function receives. userId comes from authentication
 * (session cookie or bearer token), never from a tool argument.
 */
export type Ctx = { db: Db; userId: string };

/**
 * What a transaction returns when some refusals must still be committed
 * (saved chat allergens, a recorded second-confirmation prompt). Throwing inside
 * the transaction would roll those writes back, so the refusal is returned and
 * thrown by `unwrap` after the commit.
 */
export type Outcome<T> = { ok: true; value: T } | { ok: false; error: DomainError };

export function unwrap<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw outcome.error;
  return outcome.value;
}
