// Small formatting rules shared by the chat screen.

/** "₹2,424", with Indian digit grouping (₹1,00,000). */
export function rupees(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

/** The sizes and variants in the dish data. Only these move out of the name. */
const VARIANTS = new Set(["Regular", "Large", "Special", "Combo"]);

/**
 * "Pani Puri (Special)" becomes { name: "Pani Puri", variant: "Special" }, so the card
 * can show the variant small after the name (specs/dish-tile.md 2). Other brackets stay:
 * "Veg Thali (Coastal) (Large)" keeps "(Coastal)" in the name.
 */
export function splitVariant(fullName: string): { name: string; variant: string | null } {
  const match = /^(.*\S)\s*\(([^()]+)\)$/.exec(fullName);
  if (!match || !VARIANTS.has(match[2])) return { name: fullName, variant: null };
  return { name: match[1], variant: match[2] };
}

/** "3 items", "1 item". */
export function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** The first word of a name, for "Namaste Aarav". Empty if there is no name. */
export function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/**
 * "12:42 pm", in the user's own time zone. `short` leaves out am/pm ("12:42"), for the
 * tracker's step times.
 */
export function clockTime(iso: string, short = false): string {
  const text = new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
  return short ? text.replace(/\s?[ap]m$/i, "") : text.toLowerCase();
}

/** "Cash on delivery" for "COD", the only payment method. Any other code is shown as is. */
export function paymentWord(method: string): string {
  return method === "COD" ? "Cash on delivery" : method;
}
