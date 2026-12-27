// Postgres text cannot hold the NUL character (U+0000), so a value with one would fail deep
// inside a query as a 500. It is refused at the door instead: for tools in
// lib/tools/registry.ts, for REST bodies in lib/http/respond.ts.

/** True if any text inside the value, at any depth, holds a NUL. */
export function hasNul(value: unknown): boolean {
  if (typeof value === "string") return value.includes("\0");
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(([key, inner]) => hasNul(key) || hasNul(inner));
}
