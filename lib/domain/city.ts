// Turns what a user typed ("bangalore", " Bombay ", "New Delhi") into one of the
// six dataset cities, or null if it is not one of them.

import { CITY_ALIASES, type City } from "@/lib/config";

export function normalizeCity(input: unknown): City | null {
  if (typeof input !== "string") return null;
  const key = input
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s._-]+/g, " ")
    .trim();
  // hasOwn, so inputs like "constructor" do not hit Object.prototype.
  return Object.hasOwn(CITY_ALIASES, key) ? CITY_ALIASES[key] : null;
}
