// Reads limits stated in a user's own words: a budget ("under ₹X", docs/plan.md
// section 2.7, amendment L4) and a delivery time ("in 30 minutes").
// Pure functions with no Genie or database code, so both Genie (which keeps them
// as session limits) and search_restaurants (which reads its query text) use them.
// lib/genie/budget-parse.ts and lib/genie/session.ts re-export them.
//
// Budget:
// Steps, each a small function below:
// 1. Normalise: Devanagari digits to 0-9, "teen sau" to 300, drop thousands commas, lowercase.
// 2. Split into tokens: numbers, words, and the symbols ₹ : %.
// 3. For each number, decide whether it is a budget. It must have a budget cue
//    right next to it ("under 300", "300 ke andar"), must not be followed by a
//    unit ("30 minutes", "5 km") and must not be part of a time ("8:30").
// 4. The last budget in the message wins ("under 300, actually under 400").
// 5. Strict if the cue is strict ("max", "sirf") or the message says "strictly".
//
// Lower bounds ("more than 300", "above 300") are not budgets: they have no cue.

import { BUDGET_MAX_INR, ETA_CAP_MAX_MINUTES, ETA_CAP_MIN_MINUTES } from "@/lib/config";
import type { BudgetMode } from "./constraints";
import { spokenNumbersToDigits } from "./spoken-numbers";

export type BudgetLimit = { maxTotal: number; mode: BudgetMode };

/**
 * The cheapest dish costs ₹127 all-in, so a smaller "budget" is almost certainly
 * a count ("sirf 2 biryani", "only 2"). Ignoring it cannot make the cap looser
 * than the user meant: nothing is orderable under ₹50 anyway.
 */
const MIN_BUDGET_INR = 50;

type Token = { text: string; isNumber: boolean };

/** "०", the Devanagari zero; the digits ०-९ follow it in order. Declared before the word lists, which use it. */
const DEVANAGARI_ZERO = 0x0966;

// ---- Word lists. Multi-word entries are matched word by word. ----

const CURRENCY = new Set([
  "₹", "rs", "inr", "rupee", "rupees", "rupaye", "rupaiye", "rupay", "rupye", "rupiya", "rupaya", "bucks",
  "रुपये", "रुपए", "रूपये", "रुपया", "रु",
]);

/** A number followed by one of these is not money: "30 minutes", "8 baje", "5 km", "4 people", "4.5 star". */
const UNITS = new Set([
  "min", "mins", "minute", "minutes", "minat", "mint", "sec", "secs", "second", "seconds",
  "hr", "hrs", "hour", "hours", "ghanta", "ghante", "baje", "bje", "am", "pm",
  "km", "kms", "kilometre", "kilometer", "people", "person", "persons", "pax", "log", "logon", "logo",
  "plate", "plates", "piece", "pieces", "pcs", "item", "items", "star", "stars", "x", "%",
  "calorie", "calories", "kcal", "gram", "grams", "gm", "ml",
  "मिनट", "घंटे", "घंटा", "बजे", "लोग", "लोगों", "किमी", "प्लेट",
]);

type Cue = { words: string[]; strict: boolean; needsCurrency?: boolean };

function cues(list: Array<[phrase: string, strict: boolean, needsCurrency?: boolean]>): Cue[] {
  // Longest first, so "not more than" is tried before any shorter phrase.
  return list
    .map(([phrase, strict, needsCurrency]) => ({ words: tokenize(phrase).map((t) => t.text), strict, needsCurrency }))
    .sort((a, b) => b.words.length - a.words.length);
}

/** Cues just before the number: "under 300", "budget is 500", "sirf 300". "t spend over" is how "can't spend over" splits. */
const CUES_BEFORE = cues([
  ["under", false], ["below", false], ["within", false], ["upto", false], ["up to", false],
  ["less than", false], ["lesser than", false], ["budget", false], ["budget is", false], ["budget of", false],
  ["budget hai", false], ["around", false], ["about", false], ["roughly", false], ["approx", false],
  ["approximately", false], ["lagbhag", false], ["लगभग", false],
  ["for", false, true], ["in", false, true],
  ["max", true], ["maximum", true], ["at most", true], ["not more than", true], ["no more than", true],
  ["not above", true], ["not over", true], ["only have", true], ["only", true], ["strictly", true],
  ["t spend more than", true], ["t spend over", true], ["cannot spend more than", true], ["cannot spend over", true],
  ["max budget", true], ["max budget is", true], ["max budget of", true], ["max budget hai", true],
  ["maximum budget", true], ["maximum budget is", true], ["maximum budget of", true], ["maximum budget hai", true],
  ["max is", true], ["max of", true], ["maximum is", true], ["maximum of", true],
  ["my limit", true], ["my limit is", true], ["meri limit", true], ["budget limit", true], ["budget limit is", true],
  ["hard limit", true], ["hard limit is", true], ["hard limit of", true],
  ["t go over", true], ["t go above", true], ["dont go over", true], ["dont go above", true],
  ["not go over", true], ["not go above", true], ["not exceed", true], ["t exceed", true], ["dont exceed", true],
  ["not spend more than", true], ["not spend over", true], ["dont spend more than", true], ["dont spend over", true],
  ["t spend above", true], ["cannot spend above", true], ["dont spend above", true], ["not spend above", true],
  ["nothing over", true], ["nothing above", true], ["nothing more than", true], ["never over", true], ["never above", true],
  ["no budget above", true], ["limit", true], ["limit is", true], ["limit of", true], ["cap", true], ["cap is", true], ["cap of", true],
  ["sirf", true], ["bas", true], ["सिर्फ", true], ["सिर्फ़", true], ["बस", true],
]);

/** "300 se zyada nahi", "300 se upar mat": every way of writing "not more than" after the amount. */
const NOT_MORE_THAN = ["se zyada", "se jyada", "se zyaada", "se upar", "से ज़्यादा", "से ज्यादा", "से ऊपर"].flatMap((more) =>
  ["nahi", "nahin", "nai", "mat", "na", "नहीं", "मत", "न"].flatMap((not) => [`${more} ${not}`, `${more} bilkul ${not}`]),
);

/** Cues just after the number (and any currency word): "300 ke andar", "₹300 max". */
const CUES_AFTER = cues([
  ["ke andar", false], ["ke under", false], ["se kam", false], ["se neeche", false], ["tak", false],
  ["ke niche", false], ["ke neeche", false], ["se niche", false], ["hai bas", true],
  ["mein", false, true], ["me", false, true], ["ke aas paas", false], ["ke aaspaas", false], ["ke around", false],
  ["ka budget", false], ["or less", false], ["or below", false], ["and below", false], ["or under", false],
  ["के अंदर", false], ["के अन्दर", false], ["से कम", false], ["तक", false], ["में", false, true],
  ["के आसपास", false], ["के आस पास", false], ["का बजट", false],
  ["max", true], ["maximum", true], ["only", true], ["tops", true],
  ["ka max budget", true], ["limit", true], ["ki limit", true], ["cap", true], ...NOT_MORE_THAN.map((phrase): [string, boolean] => [phrase, true]),
]);

/** Anywhere in the message, these make the budget strict. */
const STRICT_ANYWHERE = cues([["strictly", true], ["strict", true], ["hard limit", true], ["only have", true]]);

// ---- Steps ----

/** Step 1: "३००" → "300", "1,500" → "1500", lowercase, one Unicode form. */
function normalize(message: string): string {
  return spokenNumbersToDigits(message.normalize("NFC").toLowerCase())
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - DEVANAGARI_ZERO))
    .replace(/(\d),(?=\d)/g, "$1")
    .replace(/(\p{L})\s*:/gu, "$1 "); // "max budget: 300" is an amount; "8:30" stays a time
}

/** Step 2: numbers (with an optional decimal part), words (letters and Devanagari marks), and ₹ : %. */
function tokenize(text: string): Token[] {
  const matches = normalize(text).match(/\d+(?:\.\d+)?|[\p{L}\p{M}]+|[₹:%]/gu) ?? [];
  return matches.map((t) => ({ text: t, isNumber: /^\d/.test(t) }));
}

function matchesAt(tokens: Token[], start: number, words: string[]): boolean {
  return start >= 0 && words.every((w, k) => tokens[start + k]?.text === w);
}

/** The first cue whose words end at index `end` (for cues before the number). */
function cueEndingAt(tokens: Token[], end: number, list: Cue[]): Cue | undefined {
  return list.find((cue) => matchesAt(tokens, end - cue.words.length + 1, cue.words));
}

/** The first cue whose words start at index `start` (for cues after the number). */
function cueStartingAt(tokens: Token[], start: number, list: Cue[]): Cue | undefined {
  return list.find((cue) => matchesAt(tokens, start, cue.words));
}

const isCurrency = (t: Token | undefined) => t !== undefined && CURRENCY.has(t.text);

/** "under 300, only veg" and "under 300, max 30 minutes": "only" and "max" there belong to what follows, not to the amount. */
function startsNewWish(cue: Cue, next: Token | undefined): boolean {
  if (cue.words.length > 1 || next === undefined) return false;
  return next.isNumber || cue.words[0] === "only";
}

/** Step 3: the budget the number at index i states, or null if it is not one. */
function budgetAt(tokens: Token[], i: number): BudgetLimit | null {
  let amount = Number(tokens[i].text);
  let after = i + 1;
  if (tokens[after]?.text === "k") {
    amount *= 1000; // "2k", "1.5k"
    after += 1;
  }
  // "8:30" is a time.
  if (tokens[i - 1]?.text === ":" || tokens[after]?.text === ":") return null;

  let before = i - 1;
  let hasCurrency = false;
  while (isCurrency(tokens[before])) {
    hasCurrency = true;
    before -= 1;
  }
  while (isCurrency(tokens[after])) {
    hasCurrency = true;
    after += 1;
  }
  if (tokens[after] && UNITS.has(tokens[after].text)) return null;

  const usable = (cue: Cue | undefined) => cue && (!cue.needsCurrency || hasCurrency) ? cue : undefined;
  const cueBefore = usable(cueEndingAt(tokens, before, CUES_BEFORE));
  const cueAfter = usable(cueStartingAt(tokens, after, CUES_AFTER));
  const cue = cueBefore ?? cueAfter;
  if (!cue) return null;
  // "budget 300 max", "budget 300 se zyada nahi": the words after the amount can make it strict too.
  const strict = cue.strict || (cueAfter?.strict === true && !startsNewWish(cueAfter, tokens[after + 1]));

  const maxTotal = Math.floor(amount);
  if (maxTotal < MIN_BUDGET_INR || maxTotal > BUDGET_MAX_INR) return null;
  return { maxTotal, mode: strict ? "strict" : "flexible" };
}

function saysStrictAnywhere(tokens: Token[]): boolean {
  return tokens.some((_, i) => cueStartingAt(tokens, i, STRICT_ANYWHERE) !== undefined);
}

/** The budget stated in the message, or null if it states none. */
export function parseBudget(message: string): BudgetLimit | null {
  if (typeof message !== "string") return null;
  const tokens = tokenize(message);

  let found: BudgetLimit | null = null;
  tokens.forEach((token, i) => {
    if (!token.isNumber) return;
    // Step 4: a later budget replaces an earlier one.
    found = budgetAt(tokens, i) ?? found;
  });
  if (found === null) return null;

  // Step 5.
  const limit: BudgetLimit = found;
  return saysStrictAnywhere(tokens) ? { ...limit, mode: "strict" } : limit;
}

/** The session's limit after this message: a newly stated amount wins, otherwise the current one stays. */
export function applyBudgetMessage(current: BudgetLimit | null, message: string): BudgetLimit | null {
  return parseBudget(message) ?? current;
}

/** "ke andar" and its other spellings: an amount (or a time) must come before it. */
const WITHIN = cues([["ke andar", false], ["ke under", false], ["ke andhar", false], ["के अंदर", false], ["के अन्दर", false]]);
/** Words that make sense before "ke andar" without a number: "budget ke andar". */
const NOT_AN_AMOUNT = new Set(["budget", "limit", "range", "बजट", "ghar", "city", "area"]);

/** "is biryani ke andar egg hai kya?": here "ke andar" means "inside", and the user asks what is in a dish. */
const QUESTION_WORDS = new Set(["kya", "kaun", "kaunsa", "kaunsi", "kitna", "kitne", "kitni", "what", "क्या", "कौन", "कितना", "कितने"]);
const IS_WORDS = new Set(["hai", "hain", "he", "hota", "hoti", "hote", "है", "हैं", "होता", "होती"]);
/** Words of someone asking for food, who may well say "hai" after the limit: "... ke andar kuch khana hai". */
const REQUEST_WORDS = new Set(["khana", "chahiye", "mangwa", "mangwao", "order", "dikhao", "do", "खाना", "चाहिए"]);

function asksWhatIsInside(tokens: Token[], cueIndex: number): boolean {
  if (tokens.some((t) => QUESTION_WORDS.has(t.text))) return true;
  const isRequest = tokens.some((t) => REQUEST_WORDS.has(t.text));
  return !isRequest && tokens.slice(cueIndex).some((t) => IS_WORDS.has(t.text));
}

/**
 * True if the message sets a price limit whose number is missing: "theme song ke andar",
 * misheard from "teen sau ke andar". Genie then asks for the amount, not ignores it.
 */
export function hasUnclearAmount(message: string): boolean {
  if (parseBudget(message) || message.includes("?")) return false;
  const tokens = tokenize(message);
  return tokens.some((_, i) => {
    if (!cueStartingAt(tokens, i, WITHIN) || asksWhatIsInside(tokens, i)) return false;
    let before = i - 1;
    while (isCurrency(tokens[before])) before -= 1;
    const word = tokens[before];
    return word === undefined || !(word.isNumber || UNITS.has(word.text) || NOT_AN_AMOUNT.has(word.text));
  });
}

// ---- Delivery time ----

/** Lowercase words, with "," wherever the text had punctuation, so a list stops there. */
export function chatWords(text: string): string[] {
  return spokenNumbersToDigits(text.normalize("NFC").toLowerCase())
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/(\d),(?=\d)/g, "$1") // "2,150" is one number
    .replace(/[,;.!?|/।]+/g, " , ")
    .split(/[^\p{L}\p{M}\p{N},]+/u)
    .filter(Boolean);
}

const MINUTE_WORDS = new Set(["min", "mins", "minute", "minutes", "minat", "mint", "मिनट"]);
const HOUR_WORDS = new Set(["hour", "hours", "hr", "hrs", "ghanta", "ghante", "घंटा", "घंटे"]);

/** "in 30 minutes", "45 min ke andar", "1 hour": the limit in minutes, or null. The last one wins. */
export function statedEtaLimit(text: string): number | null {
  const tokens = chatWords(text);
  let limit: number | null = null;
  tokens.forEach((word, i) => {
    if (!/^\d+$/.test(word)) return;
    const unit = tokens[i + 1] ?? "";
    const minutes = MINUTE_WORDS.has(unit) ? Number(word) : HOUR_WORDS.has(unit) ? Number(word) * 60 : null;
    if (minutes !== null && minutes >= ETA_CAP_MIN_MINUTES && minutes <= ETA_CAP_MAX_MINUTES) limit = minutes;
  });
  return limit;
}
