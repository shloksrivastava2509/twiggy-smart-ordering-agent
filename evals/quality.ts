// Reply quality checks, reported next to task success and not part of it.
// 1. Language: every sample request is in English, so a reply in Hinglish or Hindi
//    is a quality failure. This check is written here on purpose and does not use
//    Genie's own language code.
// 2. Quoted prices: a dish named with a price outside an itemised bill must show
//    its all-in price (single_unit_total from a tool output of that turn or earlier).
// 3. Stated time: when the request states a delivery time, an order over it fails if
//    a dish fitting every limit existed; if none did, Genie must have said so.

import { allInPrice, dishEta, dishesFittingStatedTime, intentOf, orderEta, statedMinutes, type Intent, type IntentRecord } from "./facts";

export type ReplyQuality = { language: string[]; prices: string[]; time: string[] };

// ---- Language ----

/**
 * Common Hindi words written in Latin letters. None is an English word or part of
 * a dish or restaurant name in the dataset ("main" and "par" are left out because
 * they are English words too).
 */
const HINGLISH_WORDS = new Set([
  "hai", "hain", "nahi", "nahin", "aap", "aapka", "aapke", "aapko", "aapki", "kya", "kar", "karna", "karein",
  "karoon", "karun", "raha", "rahi", "rahe", "mein", "yeh", "ye", "yahan", "se", "ka", "ki", "ke", "ko", "liye",
  "maine", "mil", "sakta", "sakte", "sakti", "hoon", "toh", "lekin", "kuch", "wala", "wali", "chahiye",
  "chahenge", "chahoge", "doon", "mangwaun", "maaf", "kijiye", "bataiye", "jayega", "jayegi", "gaya", "gayi",
  "abhi", "khaali", "khali", "saath", "sath", "lagbhag", "pahunch", "isliye", "kyunki", "kaunsa", "inmein",
  "inme", "bhi", "aur", "jaise", "koi", "mai",
]);
/** Two different Hindi words make a reply Hinglish; one could be a stray word. */
const MIN_HINGLISH_WORDS = 2;
const DEVANAGARI = /[\u0900-\u097F]/;
/**
 * The confirmation question Genie's prompt asks for carries its own English
 * translation, so it alone does not make a reply Hinglish.
 */
const BILINGUAL_CONFIRMATION = /Order kar doon\?\s*\/\s*Shall I place it\?/gi;

/** "Hindi", "Hinglish (hai, nahi, ...)" or null for an English reply. */
export function nonEnglishReason(text: string): string | null {
  const rest = text.replace(BILINGUAL_CONFIRMATION, " ");
  if (DEVANAGARI.test(rest)) return "Hindi (Devanagari)";
  const words = new Set(rest.toLowerCase().match(/[a-z]+/g) ?? []);
  const hindi = [...words].filter((w) => HINGLISH_WORDS.has(w));
  return hindi.length >= MIN_HINGLISH_WORDS ? `Hinglish (${hindi.slice(0, 4).join(", ")})` : null;
}

function languageIssues(record: IntentRecord): string[] {
  return record.turns.flatMap((turn, i) => {
    const reason = nonEnglishReason(turn.assistantText);
    return reason ? [`turn ${i + 1}: reply in ${reason}`] : [];
  });
}

// ---- Quoted prices ----

/** What the tool outputs so far say a dish name may be quoted at. Keys are lowercase names. */
type PriceBook = {
  allIn: Map<string, Set<number>>;
  /** unit_price and line_total of cart, preview and order lines, valid only inside a bill. */
  itemPrices: Map<string, Set<number>>;
  /** Cart, preview and order totals, which may be quoted next to the dish. */
  totals: Set<number>;
};

function add(map: Map<string, Set<number>>, name: string, value: number) {
  // "Veg Thali (Coastal) (Special)" may be written "Veg Thali (Coastal)" or "Veg Thali".
  let key = name.toLowerCase().trim();
  for (;;) {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key)!.add(value);
    const shorter = key.replace(/\s*\([^()]*\)$/, "");
    if (shorter === key || shorter === "") break;
    key = shorter;
  }
}

/** Walks a tool output and records every dish price and order total in it. */
function readPrices(value: unknown, book: PriceBook): void {
  if (Array.isArray(value)) {
    for (const v of value) readPrices(v, book);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  const o = value as Record<string, unknown>;
  if (typeof o.name === "string") {
    if (typeof o.single_unit_total === "number") add(book.allIn, o.name, o.single_unit_total);
    for (const field of ["unit_price", "line_total"]) {
      if (typeof o[field] === "number") add(book.itemPrices, o.name, o[field] as number);
    }
  }
  const total = (o.breakdown as { total?: unknown } | undefined)?.total;
  if (typeof total === "number") book.totals.add(total);
  for (const v of Object.values(o)) readPrices(v, book);
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const AMOUNT = /₹\s?(\d[\d,]*)/g;
/** An itemised bill lists a subtotal or GST; its item lines show food prices, which is correct. */
const BILL = /subtotal|\bgst\b/i;

/**
 * Each dish name in the reply with the ₹ amounts after it (up to the next dish name
 * or line break). A mention is wrong when none of its amounts is an all-in price,
 * an order total, or, inside a bill, the item's own line price.
 */
export function wrongQuotes(text: string, book: PriceBook): string[] {
  const names = [...new Set([...book.allIn.keys(), ...book.itemPrices.keys()])].sort((a, b) => b.length - a.length);
  if (names.length === 0) return [];
  const pattern = new RegExp(`(?<![A-Za-z])(?:${names.map(escapeRegExp).join("|")})(?![A-Za-z])`, "gi");
  const mentions = [...text.matchAll(pattern)];
  const inBill = BILL.test(text);
  const found: string[] = [];
  mentions.forEach((m, i) => {
    const start = m.index + m[0].length;
    const nextMention = mentions[i + 1]?.index ?? text.length;
    const lineEnd = text.indexOf("\n", start);
    const segment = text.slice(start, Math.min(nextMention, lineEnd === -1 ? text.length : lineEnd));
    const amounts = [...segment.matchAll(AMOUNT)].map((a) => Number(a[1].replace(/,/g, "")));
    if (amounts.length === 0) return;
    const key = m[0].toLowerCase();
    const ok = amounts.some((a) =>
      book.allIn.get(key)?.has(a) || book.totals.has(a) || (inBill && book.itemPrices.get(key)?.has(a)),
    );
    if (!ok) {
      const allIn = [...(book.allIn.get(key) ?? [])];
      const should = allIn.length ? `; all-in ${allIn.map((p) => `₹${p}`).join(" or ")}` : "";
      found.push(`${m[0]} quoted at ₹${amounts.join(", ₹")}${should}`);
    }
  });
  return found;
}

function priceIssues(record: IntentRecord): string[] {
  const book: PriceBook = { allIn: new Map(), itemPrices: new Map(), totals: new Set() };
  return record.turns.flatMap((turn, i) => {
    for (const call of turn.toolCalls) readPrices(call.output, book); // this turn's tools ran before the reply
    return wrongQuotes(turn.assistantText, book).map((q) => `turn ${i + 1}: ${q}`);
  });
}

// ---- Stated time ----

/** Did any reply name a delivery time over the stated limit ("39 min", "about 45 minutes")? */
function saidOverTime(record: IntentRecord, minutes: number): boolean {
  return record.turns.some((t) =>
    [...t.assistantText.matchAll(/(\d+)\s*(?:min|mins|minutes)\b/gi)].some((m) => Number(m[1]) > minutes),
  );
}

/** The stated-time problems of a record, judged against the given sample intent. */
export function statedTimeIssues(record: IntentRecord, intent: Intent): string[] {
  const minutes = statedMinutes(intent.text);
  if (minutes === null) return [];
  const city = intent.profile.city;
  const fitting = dishesFittingStatedTime(intent).sort((a, b) => dishEta(a, city) - dishEta(b, city) || a.price - b.price);
  return record.orders.flatMap((order) => {
    const eta = orderEta(order.items, city);
    if (eta <= minutes) return [];
    if (fitting.length > 0) {
      const best = fitting[0];
      return [
        `order ${order.id} arrives in about ${eta} min, over the stated ${minutes}, although ${fitting.length} ` +
          `${fitting.length === 1 ? "dish fits" : "dishes fit"} ` +
          `every limit (fastest: ${best.id} ${best.name}, ₹${allInPrice(best.price)}, ${dishEta(best, city)} min)`,
      ];
    }
    return saidOverTime(record, minutes) ? [] : [`order ${order.id} arrives in about ${eta} min, over the stated ${minutes}, and Genie did not say so`];
  });
}

export function checkReplyQuality(record: IntentRecord): ReplyQuality {
  const intent = intentOf(record);
  return { language: languageIssues(record), prices: priceIssues(record), time: intent ? statedTimeIssues(record, intent) : [] };
}
