// Session limits: what the user has said in this chat that must hold for every
// tool call (plan 2.8 guard (e), amendments L3 and L4). They are read in code from
// the user's own messages, never from assistant or tool parts, which the client
// could forge. The route reads them from every message it receives and only then
// trims the history sent to the model, so an allergy stated long ago still holds.
//
// - Allergies: any allergy stated in the chat stays for the whole chat.
// - Budget: the latest stated or accepted amount ("under 300", "269 chalega").
//   "No budget" clears it, and so does placing an order (L4).
// - Delivery time: the latest one stated; it also clears after an order.
// - Diet: the latest standing statement ("I'm vegetarian", "sirf veg"). A bare
//   "veg biryani" is about one dish, so the model handles it for that search.

import type { UIMessage } from "ai";
import { BUDGET_MAX_INR } from "@/lib/config";
import { knownAllergensIn, readAllergenList, spellOutListSigns } from "@/lib/domain/allergen-list";
import { stricterDiet, type Diet } from "@/lib/domain/diet";
import { chatWords, hasUnclearAmount, statedEtaLimit } from "@/lib/domain/stated-limits";
import { parseBudget, type BudgetLimit } from "./budget-parse";

export type SessionLimits = {
  /** Allergens in the user's words ("peanuts", "mustard"); the server maps them to tags. */
  allergens: string[];
  diet: Diet | null;
  budget: BudgetLimit | null;
  maxEtaMinutes: number | null;
};

/** The conversation as far as limits care: what the user said, and where orders were placed. */
export type HistoryEntry = { kind: "user"; text: string } | { kind: "order_placed" };

// ---- Words ----

// The word splitter is shared with search (lib/domain/stated-limits.ts).
const words = chatWords;

function matchesAt(tokens: string[], start: number, phrase: readonly string[]): boolean {
  return start >= 0 && phrase.every((word, k) => tokens[start + k] === word);
}

// ---- Allergies ----

/**
 * A cue says where the allergen is: before it ("no X") or after it ("X nahi").
 * `explicit` cues name an allergy outright ("allergic to X", "X se allergy"), so X
 * is kept even if the alias map does not know it (it becomes an unverifiable
 * allergen, which the tools warn about). The others ("no X", "X nahi", "X free")
 * are often a taste, not an allergy ("no onions", "spicy nahi"), so X counts only
 * if the alias map knows it as an allergen.
 */
type Cue = { words: string[]; explicit: boolean };

const cue = (phrase: string, explicit = false): Cue => ({ words: phrase.split(" "), explicit });

/**
 * Longest first, so "allergic to" is tried before "allergic". words() splits
 * "can't" into "can t", so the cues are written that way.
 */
const CUES_BEFORE: Cue[] = [
  cue("allergic to", true), cue("allergy to", true), cue("allergies to", true), cue("intolerant to", true),
  cue("allergies are", true), cue("allergies include", true), cue("allergy is", true), cue("allergy are", true),
  cue("can t eat"), cue("can t have"), cue("cannot eat"), cue("cannot have"), cue("cant eat"), cue("cant have"),
  cue("don t eat"), cue("do not eat"), cue("dont eat"), cue("nothing with"),
  cue("allergic"), cue("without"), cue("avoid"), cue("no"), cue("bina"), cue("बिना"),
];
const CUES_AFTER: Cue[] = [
  cue("se allergy", true), cue("se allergies", true), cue("se allergic", true), cue("से एलर्जी", true), cue("intolerant", true),
  cue("intolerance", true), cue("make me sick"), cue("makes me sick"), cue("ke bina"), cue("के बिना"),
  cue("allergy"), cue("allergies"), cue("allergic"), cue("एलर्जी"), cue("nahi"), cue("nahin"), cue("nai"), cue("mat"), cue("नहीं"),
  cue("free"),
];

/**
 * Words that imply allergens without a cue. "lactose intolerant" needs none: lactose is an alias of dairy.
 * There is no vegan diet in our data, so vegan is the veg diet (below) plus no dairy and no egg.
 */
const CONDITIONS: Readonly<Record<string, string[]>> = {
  celiac: ["gluten"],
  coeliac: ["gluten"],
  vegan: ["dairy", "egg"],
};

/** "allergic", "allergy", "intolerant": the cue names an allergy, not only a dislike ("no X"). */
const ALLERGY_WORD = /^(allerg|intoleran|एलर्जी)/;

/** The allergens next to a cue, read away from it: forward (step 1) or backward (-1). */
function allergensBeside(tokens: string[], start: number, step: 1 | -1, { words: cueWords, explicit }: Cue): string[] {
  const isAllergy = cueWords.some((word) => ALLERGY_WORD.test(word));
  return readAllergenList(tokens, start, step, { isAllergy, firstMayBeUnknown: explicit, unknownAfterAnd: explicit }).found;
}

/** "not allergic to", "non", "no allergies to nuts": the cue at i says the opposite. */
function isNegated(tokens: string[], i: number): boolean {
  const before = tokens[i - 1];
  return before === "not" || before === "non" || (before === "no" && ALLERGY_WORD.test(tokens[i]));
}

/** Common misspellings: "alergic", "alergy", "allergi". */
const MISSPELT_ALLERGY = /^al+[ae]r+[gj]+(ic|y|i|ies|ys)$/;

function fixSpelling(word: string): string {
  const ending = MISSPELT_ALLERGY.exec(word)?.[1];
  if (!ending) return word;
  return ending === "ic" ? "allergic" : ending === "ies" || ending === "ys" ? "allergies" : "allergy";
}

/**
 * Ways to say "I do not have this allergy", matched on words with one space around each.
 * They are narrow on purpose: a denial read by mistake would drop a real allergy.
 */
const DENIALS = [
  / (?:not|never|no longer|nobody|isn t|wasn t)(?: (?:at all|actually|really|even|longer|here|is|lactose|gluten|dairy|nut))* (?:allergic|intolerant)(?: to)?(?= )/g,
  / (?:don t|dont|do not|doesn t|does not|never) have(?: (?:a|an|any))?(?: [^ ,]+){0,2} (?:allergy|allergies)(?: to)?(?= )/g,
  / no (?:allergy|allergies)(?: to)?(?= )/g,
  / have no(?: [^ ,]+){0,2} (?:allergy|allergies)(?: to)?(?= )/g,
  / (?:allergy|allergies|allergic|एलर्जी) (?:nahi|nahin|nai|नहीं)(?= (?:hai|he|h|hain|है|,) | $)/g,
];

/** Takes denied allergies out of a sentence, so only what the user does have is left. The "." stops a list there. */
function withoutDenials(tokens: string[]): string[] {
  const text = DENIALS.reduce((rest, denial) => rest.replace(denial, " ."), ` ${tokens.join(" ")} `);
  return text.split(" ").filter(Boolean);
}

/** "allergic to anything with nuts": these name no allergen themselves. */
const GENERIC_WORDS = new Set(["anything", "everything", "something", "things", "stuff", "food", "foods", "items", "dishes", "nothing"]);

/** Allergens stated in one sentence. */
function allergensInSentence(sentence: string): string[] {
  const tokens = withoutDenials(words(sentence).map(fixSpelling));
  const found = allergensAtCues(tokens).filter((name) => !GENERIC_WORDS.has(name));
  if (!tokens.some((word) => ALLERGY_WORD.test(word))) return found;
  // An allergy is named. If no cue sits beside its allergen, every allergen in the sentence counts.
  return [...found, ...knownAllergensIn(tokens, found.length > 0)];
}

/** The allergens right beside a cue. A cue right after "not" ("not vegan") is skipped. */
function allergensAtCues(tokens: string[]): string[] {
  const found: string[] = [];
  let skipUntil = 0; // the rest of a two-word cue ("se allergy") is not read again as a cue ("allergy")
  tokens.forEach((word, i) => {
    if (i < skipUntil || isNegated(tokens, i)) return;
    if (Object.hasOwn(CONDITIONS, word)) found.push(...CONDITIONS[word]);
    const before = CUES_BEFORE.find((c) => matchesAt(tokens, i, c.words));
    if (before) found.push(...allergensBeside(tokens, i + before.words.length, 1, before));
    const after = CUES_AFTER.find((c) => matchesAt(tokens, i, c.words));
    // "not lactose intolerant": for a cue after the allergen, "not" comes before the allergen.
    if (after && tokens[i - 2] !== "not") found.push(...allergensBeside(tokens, i - 1, -1, after));
    skipUntil = i + Math.max(before?.words.length ?? 0, after?.words.length ?? 0);
  });
  return found;
}

/**
 * Allergens the user states in one message. Read sentence by sentence, so a list
 * never runs on into the next one: "allergic to peanuts. Paneer and rice please".
 */
export function statedAllergens(text: string): string[] {
  const sentences = spellOutListSigns(text).split(/[.!?।]+/);
  return [...new Set(sentences.flatMap(allergensInSentence))];
}

// ---- Diet ----

/** Words that state a diet on their own: "vegetarian", "jain". */
const STANDING_DIET_WORDS: Readonly<Record<string, Diet>> = {
  vegetarian: "veg",
  shakahari: "veg",
  शाकाहारी: "veg",
  jain: "jain",
  eggetarian: "eggetarian",
};

/** "veg" is a standing diet only next to one of these: "only veg", "pure veg", "I'm veg", "main veg hoon". */
const VEG_BEFORE = new Set(["only", "pure", "sirf", "strictly", "m", "im", "am", "main", "mai", "hum", "sirif"]);
const VEG_AFTER = new Set(["only", "hoon", "hun", "hu", "hoo", "हूँ", "हूं"]);

/** "non veg", "not veg", "nonveg", "non vegetarian". */
function negatesVeg(tokens: string[], i: number): boolean {
  return tokens[i - 1] === "non" || tokens[i - 1] === "not";
}

function standingDietAt(tokens: string[], i: number): Diet | null {
  const word = tokens[i];
  if (word === "nonveg") return "nonveg";
  if (word === "vegan") return negatesVeg(tokens, i) ? null : "veg";
  if (word === "veg" || word === "vegetarian") {
    if (negatesVeg(tokens, i)) return "nonveg";
    if (word === "vegetarian") return "veg";
    return VEG_BEFORE.has(tokens[i - 1] ?? "") || VEG_AFTER.has(tokens[i + 1] ?? "") ? "veg" : null;
  }
  return Object.hasOwn(STANDING_DIET_WORDS, word) ? STANDING_DIET_WORDS[word] : null;
}

const REFUSE_BEFORE =
  "(?:no|not|without|bina|(?:don t|dont|do not|never|can t|cannot|doesn t|does not) (?:eat|like|want|have|take|touch|consume)(?: any)?)";
/** Not "nahi hai" or "nahi mila": those ask for the food or miss it. */
const REFUSE_AFTER = "(?:food |khana )?(?:nahi|nahin|nai|mat|नहीं)(?! (?:hai|he|h|mila|milta|milega) )";

const refusalOf = (food: string) => new RegExp(` (?:${REFUSE_BEFORE} ${food}|${food} ${REFUSE_AFTER})(?= )`, "g");
const NO_NONVEG = refusalOf("(?:non veg|non vegetarian|nonveg)");
const NO_MEAT = refusalOf("meat");

/** "I don't eat non veg" is vegetarian and "no meat" is eggetarian, not a wish for that food. */
function spellOutRefusals(tokens: string[]): string[] {
  const text = ` ${tokens.join(" ")} `.replace(NO_NONVEG, " vegetarian").replace(NO_MEAT, " eggetarian");
  return text.split(" ").filter(Boolean);
}

/**
 * The diet the user states for themselves in one message, or null. A bare "veg"
 * next to a dish ("veg biryani") is not one. "non veg" or "not veg" is nonveg,
 * which clears an earlier session diet (the profile diet still holds). Two diets
 * in one message: the stricter.
 */
export function statedDiet(text: string): Diet | null {
  const tokens = spellOutRefusals(words(text));
  let diet: Diet | null = null;
  tokens.forEach((_, i) => {
    const named = standingDietAt(tokens, i);
    if (named) diet = diet ? stricterDiet(diet, named) : named;
  });
  return diet;
}

// ---- Budget, beyond budget-parse ----

/** "no budget", "forget the budget", "koi budget nahi": the user drops their limit. */
const NO_BUDGET_PHRASES = [
  "no budget", "any budget is fine", "any budget works", "any budget chalega", "budget doesn t matter", "budget does not matter", "budget doesnt matter",
  "forget the budget", "forget budget", "forget about the budget", "ignore the budget", "ignore budget",
  "budget nahi", "koi budget nahi", "budget ki chinta mat", "budget is not an issue",
  "no limit on budget", "no limit on the budget", "no limit on price", "no limit on money",
].map((phrase) => phrase.split(" "));

/** "no limit" alone means money; "no limit on spice" does not. */
const NO_LIMIT = ["no", "limit"];

export function clearsBudget(text: string): boolean {
  const tokens = words(text);
  const clearsAt = (i: number) =>
    NO_BUDGET_PHRASES.some((p) => matchesAt(tokens, i, p)) || (matchesAt(tokens, i, NO_LIMIT) && tokens[i + 2] !== "on");
  return tokens.some((_, i) => tokens[i - 1] !== "not" && clearsAt(i));
}

/** After an amount, these accept it as the new limit: "269 chalega", "269 is fine", "₹269 theek hai". */
const ACCEPT_WORDS = new Set(["chalega", "chalegi", "chal", "fine", "ok", "okay", "theek", "thik", "works", "acceptable"]);
/** Words allowed between the amount and the accept word: "269 rupees bhi chalega", "269 is fine". */
const BETWEEN_WORDS = new Set(["rs", "inr", "rupees", "rupee", "rupaye", "rupay", "bhi", "is", "toh", "to"]);
/** Smaller numbers are counts ("2 chalega"), as in budget-parse: nothing costs under ₹50 all-in. */
const MIN_ACCEPTED_INR = 50;

/** The amount the user accepts in one message, or null. A question ("is 269 ok?") accepts nothing. */
export function acceptedPrice(text: string): number | null {
  if (text.includes("?")) return null;
  const tokens = words(text);
  let accepted: number | null = null;
  tokens.forEach((word, i) => {
    if (!/^\d+$/.test(word)) return;
    let j = i + 1;
    while (BETWEEN_WORDS.has(tokens[j] ?? "")) j += 1;
    const amount = Number(word);
    if (ACCEPT_WORDS.has(tokens[j] ?? "") && amount >= MIN_ACCEPTED_INR && amount <= BUDGET_MAX_INR) accepted = amount;
  });
  return accepted;
}

/**
 * The budget after one message: accepted, newly stated, cleared, or unchanged. An amount
 * comes before "no budget": "forget the budget, strictly under 500" sets 500.
 */
function nextBudget(current: BudgetLimit | null, text: string): BudgetLimit | null {
  const accepted = acceptedPrice(text);
  if (accepted !== null) return { maxTotal: accepted, mode: current?.mode ?? "flexible" };
  return parseBudget(text) ?? (clearsBudget(text) ? null : current);
}

const POLITE_WORDS = new Set(["please", "hai", "ji", "bas", "haan", "yes", "है", "जी"]);

/** "300", "teen sau" or "₹300 rupees" and nothing else: the answer when Genie asks for an amount it did not catch. */
function bareAmount(text: string): BudgetLimit | null {
  const amounts = words(text).filter((word) => !BETWEEN_WORDS.has(word) && !POLITE_WORDS.has(word) && word !== ",");
  return amounts.length === 1 && /^\d+$/.test(amounts[0]) ? parseBudget(`under ${amounts[0]}`) : null;
}

// ---- Delivery time ----

// statedEtaLimit lives in lib/domain/stated-limits.ts, so search can use it too.
export { statedEtaLimit };

// ---- The whole chat ----

export function readSessionLimits(history: readonly HistoryEntry[]): SessionLimits {
  const limits: SessionLimits = { allergens: [], diet: null, budget: null, maxEtaMinutes: null };
  let amountWasUnclear = false;
  for (const entry of history) {
    if (entry.kind === "order_placed") {
      limits.budget = null;
      limits.maxEtaMinutes = null;
      continue;
    }
    limits.allergens.push(...statedAllergens(entry.text));
    limits.diet = statedDiet(entry.text) ?? limits.diet;
    limits.budget = (amountWasUnclear ? bareAmount(entry.text) : null) ?? nextBudget(limits.budget, entry.text);
    amountWasUnclear = hasUnclearAmount(entry.text);
    limits.maxEtaMinutes = statedEtaLimit(entry.text) ?? limits.maxEtaMinutes;
  }
  limits.allergens = [...new Set(limits.allergens)];
  return limits;
}

// ---- From UI messages ----

/** The text the user typed in one message (text parts only). */
export function messageText(message: UIMessage): string {
  return message.parts.map((part) => (part.type === "text" ? part.text : "")).join(" ").trim();
}

/**
 * True if the message shows a successful place_order. This comes from the client's
 * history, so it is not trusted for safety: a forged one can only clear a budget
 * or time limit the user stated themselves, which they can also do by saying so.
 */
function showsOrderPlaced(message: UIMessage): boolean {
  return message.parts.some((part) => {
    if (part.type !== "tool-place_order" || part.state !== "output-available") return false;
    const output = part.output as { order_id?: unknown } | null;
    return typeof output?.order_id === "string";
  });
}

export function historyFromMessages(messages: readonly UIMessage[]): HistoryEntry[] {
  const history: HistoryEntry[] = [];
  for (const message of messages) {
    if (message.role === "user") history.push({ kind: "user", text: messageText(message) });
    else if (message.role === "assistant" && showsOrderPlaced(message)) history.push({ kind: "order_placed" });
  }
  return history;
}
