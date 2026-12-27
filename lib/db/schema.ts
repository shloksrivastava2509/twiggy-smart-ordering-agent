import { readFileSync } from "node:fs";

/** The full text of lib/db/schema.sql. Used by scripts/migrate.ts and the test database. */
export function readSchema(): string {
  return readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
}
