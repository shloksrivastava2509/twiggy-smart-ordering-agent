// Reading a free-text search query ("paneer biryani without nuts, something spicy").
// Each word is one of: a dish word (must be in the dish name), a cuisine, a diet,
// a spice wish, an allergen to avoid ("no X", "X free"), or filler.
// Genie reuses the allergen reading for the user's own messages (amendment L3).

import { isKnownAllergen, phraseAt, readAllergenList, spellOutListSigns } from "./allergen-list";
import { stricterDiet, type Diet } from "./diet";

export const CUISINES = [
  "South Indian", "North Indian", "Chinese", "Biryani", "Street Food", "Healthy", "Desserts", "Seafood",
] as const;
export type Cuisine = (typeof CUISINES)[number];

/** Spice levels a spice word stands for (dish spice runs 0 to 5). */
export const SPICY_MIN_LEVEL = 3;
export const MILD_MAX_LEVEL = 2;

/** Words that say nothing about which food: they never match a dish name. */
const STOP_WORDS = new Set([
  "a", "an", "the", "i", "im", "am", "me", "my", "we", "us", "our", "you", "it", "is", "are", "be",
  "please", "pls", "want", "wanna", "would", "like", "love", "need", "get", "give", "order", "send", "bring",
  "find", "show", "search", "make", "for", "from", "with", "in", "at", "on", "of", "to", "and", "or", "some",
  "something", "anything", "any", "whatever", "they", "them", "their", "recommend", "recommended",
  "nice", "good", "great", "tasty", "yummy", "delicious", "best", "special", "light", "heavy", "quick", "fast",
  "cheap", "hot", "food", "foods", "meal", "meals", "dish", "dishes", "dinner", "lunch",
  "breakfast", "snack", "snacks", "tonight", "today", "now", "hungry", "restaurant", "restaurants", "place",
  "under", "below", "within", "less", "than", "upto", "max", "maximum", "budget", "strictly", "only",
  "rs", "inr", "rupees", "rupee", "minute", "minutes", "mins", "min", "one", "two", "three", "four",
  "people", "person", "office", "non",
  "kuch", "khana", "accha", "achha", "chahiye", "mujhe", "de", "do", "dedo", "mein", "se", "ka", "ki", "ke",
  "aur", "ya", "bhi", "koi",
]);

/**
 * The rest of a sentence a client may pass whole ("something spicy that arrives
 * in 30 minutes"). Like STOP_WORDS, these never match a dish name.
 *
 * An unknown word cannot be told apart from an unknown dish by looking at it:
 * "that" and "sushi" both appear in no dish name. So only words on this closed
 * list are dropped; any other unknown word stays a dish word, and the search
 * then says plainly that it does not exist. Never list a word that changes the
 * meaning when dropped ("not", "don", "nothing", "except", "but"), nor a food.
 * tests/integration/search.test.ts checks that none of these is in a dish or
 * restaurant name.
 */
export const SENTENCE_WORDS: ReadonlySet<string> = new Set([
  // Grammar
  "that", "which", "who", "what", "this", "these", "those", "there", "here", "its", "s", "m", "ll", "ve", "re",
  "can", "could", "should", "will", "shall", "may", "might", "must", "have", "has", "had", "was", "were", "been",
  "does", "did", "by", "into", "about", "around", "near", "nearby", "over", "after", "before", "until", "till",
  "via", "per", "as", "so", "then", "also", "just", "very", "really", "too", "much", "more", "most", "up",
  "he", "she", "his", "her", "him", "myself", "someone", "everyone", "family", "friends", "guests",
  // Delivery and time
  "arrive", "arrives", "arriving", "arrival", "come", "comes", "coming", "deliver", "delivers", "delivered",
  "delivering", "delivery", "reach", "reaches", "reaching", "take", "takes", "taking", "ready", "quickly",
  "asap", "soon", "hour", "hours", "hr", "hrs", "eta", "time", "home", "doorstep",
  // Ordering and wanting
  "buy", "eat", "eating", "try", "craving", "crave", "feel", "feeling", "mood", "looking", "look", "prefer",
  "suggest", "suggestion", "suggestions", "option", "options", "choose", "pick", "stuff", "cost", "costs",
  "costing", "price", "priced", "top", "rated", "rating", "popular", "famous", "else", "spend", "total", "approx", "approximately", "roughly", "diet", "pure",
  // Number words (numbers are never matched)
  "five", "six", "ten", "twenty", "thirty", "forty", "fifty", "hundred", "thousand", "half",
]);

/** Query words that tighten the diet instead of matching names. */
const DIET_WORDS: Readonly<Record<string, Diet>> = {
  veg: "veg",
  vegetarian: "veg",
  shakahari: "veg",
  jain: "jain",
  eggetarian: "eggetarian",
};

/** Query words that name a cuisine. None of them occurs in a dish name. */
const CUISINE_WORDS: Readonly<Record<string, readonly Cuisine[]>> = {
  "south indian": ["South Indian"],
  "north indian": ["North Indian"],
  "street food": ["Street Food"],
  "sea food": ["Seafood"],
  indian: ["South Indian", "North Indian"],
  chinese: ["Chinese"],
  dessert: ["Desserts"],
  desserts: ["Desserts"],
  sweet: ["Desserts"],
  sweets: ["Desserts"],
  mithai: ["Desserts"],
  meetha: ["Desserts"],
  healthy: ["Healthy"],
  seafood: ["Seafood"],
};

type SpiceWish = "spicy" | "mild";

/** Spice words; two-word phrases are matched first, so "less spicy" is mild. */
const SPICE_WORDS: Readonly<Record<string, SpiceWish>> = {
  "less spicy": "mild",
  "not spicy": "mild",
  "no spicy": "mild",
  "kam teekha": "mild",
  "kam tikha": "mild",
  "कम तीखा": "mild",
  mild: "mild",
  spicy: "spicy",
  teekha: "spicy",
  tikha: "spicy",
  तीखा: "spicy",
};

/** "no X", "without X", "avoid X", "allergic to X": X is an allergen, not a food. */
const ALLERGEN_BEFORE = new Set(["no", "without", "avoid", "allergic"]);
/** "X free", "X allergy": the word before is an allergen ("sugar free" is not: see parseQuery). */
const ALLERGEN_AFTER = new Set(["free", "allergy", "allergies"]);
/**
 * "nothing with X", "not X", "can't eat X": X is avoided, but only if X is a known
 * allergen. These are often a taste ("not too oily"), so an unknown X is not taken
 * as an allergy. "can't" splits into "can t".
 */
const AVOID_IF_ALLERGEN_BEFORE: readonly string[][] = [
  ["nothing", "with"], ["not"], ["can", "t", "eat"], ["can", "t", "have"], ["cant", "eat"], ["cannot", "eat"],
  ["don", "t", "eat"], ["dont", "eat"], ["do", "not", "eat"],
];
/** "non veg", "non-veg", "non vegetarian": the user wants meat, fish or egg dishes with no diet limit. */
const NON_VEG_PAIRS = new Set(["non veg", "non vegetarian"]);
const NON_VEG_WORDS = new Set(["nonveg", "nonvegetarian"]);
/** "I don't eat non veg", "no non veg": one of these just before it turns the wish around. */
const NEGATIONS = new Set(["no", "not", "t", "dont", "never", "without", "avoid", "cannot", "cant"]);
/** "cheapest biryani": a wish about the order of the results, not a dish word. */
const CHEAPEST_WORDS = new Set(["cheapest", "sasta", "sabse", "sasti"]);
/** "allergies are X", "my allergy is X", "allergies to X": X starts a list. */
const ALLERGIES_ARE = new Set(["allergies are", "allergies include", "allergies to", "allergy is", "allergy are", "allergy to"]);

const NON_WORD = /[^\p{L}\p{M}\p{N}]+/u;

export type ParsedQuery = {
  text: string;
  /** Words that must appear in the dish name. */
  dishWords: string[];
  /** Cuisines named in the query, or empty for any. */
  cuisines: Cuisine[];
  /** Words after "no", "without" etc., added to the allergens to avoid. */
  avoid: string[];
  /** A diet named in the query ("veg", "jain"), applied only if stricter. */
  diet: Diet | null;
  /** "non-veg" was asked for: only such dishes match. */
  nonVeg: boolean;
  /** "cheapest": show the lowest all-in price first. */
  cheapestFirst: boolean;
  /** From "spicy" (min 3) or "mild" / "less spicy" (max 2). */
  minSpice: number | null;
  maxSpice: number | null;
  /** Numbers, which are never matched. */
  ignored: string[];
  /** "X free" wishes that are not allergens ("sugar free"): our data cannot check them. */
  unchecked: string[];
  /** Restaurant names with their number ("spice house 7"), lowercase. See parseQuery. */
  restaurants: string[];
};

const isPunctuation = (token: string) => token === "," || token === ".";

/** The number of words of the cue in AVOID_IF_ALLERGEN_BEFORE that starts at i, or 0. */
function avoidCueLength(tokens: string[], i: number): number {
  const cue = AVOID_IF_ALLERGEN_BEFORE.find((words) => words.every((w, k) => tokens[i + k] === w));
  return cue ? cue.length : 0;
}

/** True if "no", "not", "don't eat" or similar stands within the two words before i. */
function isNegatedAt(tokens: string[], i: number): boolean {
  return tokens.slice(Math.max(0, i - 2), i).some((word) => NEGATIONS.has(word));
}

/** Lowercase words. Letters and combining marks count, so Devanagari works (no \b). */
export function tokenize(text: string): string[] {
  return text.normalize("NFC").toLowerCase().split(NON_WORD).filter(Boolean);
}

/** Like tokenize, but keeps "." where a sentence ended and "," for other punctuation, so a list of allergens can stop there. */
function tokenizeQuery(text: string): string[] {
  return spellOutListSigns(text)
    .normalize("NFC")
    .toLowerCase()
    .replace(/[,;|/]+|[.!?।](?=\S)/g, " , ")
    .replace(/[.!?।]+/g, " . ")
    .split(/[^\p{L}\p{M}\p{N},.]+/u)
    .filter(Boolean);
}

/**
 * Reads the allergens starting at i: "nuts", "tree nuts and dairy". The first word is
 * always taken (an unknown one becomes an unverifiable allergen); the others only if
 * they are known, because an unknown word may be the dish. Returns the index after the list.
 */
function readAvoidList(tokens: string[], i: number, into: string[], isAllergy: boolean): number {
  const list = readAllergenList(tokens, i, 1, { isAllergy, firstMayBeUnknown: true, unknownAfterAnd: false });
  into.push(...list.found);
  return list.end;
}

function applySpice(parsed: ParsedQuery, wish: SpiceWish): void {
  if (wish === "spicy") parsed.minSpice = SPICY_MIN_LEVEL;
  else parsed.maxSpice = MILD_MAX_LEVEL;
}

/**
 * Reads a query. `restaurantBaseNames` holds restaurant names without their number
 * ("spice house"); such a name followed by a number ("spice house 7") is read as a
 * restaurant, not as dish words. search.ts then looks it up in every city.
 */
export function parseQuery(text: string, restaurantBaseNames: ReadonlySet<string> = new Set()): ParsedQuery {
  const tokens = tokenizeQuery(text);
  const parsed: ParsedQuery = {
    text: text.trim(), dishWords: [], cuisines: [], avoid: [], diet: null, minSpice: null, maxSpice: null,
    ignored: [], unchecked: [], restaurants: [], nonVeg: false, cheapestFirst: false,
  };
  const cuisines = new Set<Cuisine>();

  let i = 0;
  while (i < tokens.length) {
    const word = tokens[i];
    const pair = i + 1 < tokens.length ? `${word} ${tokens[i + 1]}` : "";

    const cueLength = avoidCueLength(tokens, i);

    if (isPunctuation(word)) {
      i += 1;
    } else if (restaurantBaseNames.has(pair) && /^\p{N}+$/u.test(tokens[i + 2] ?? "")) {
      // "Spice House 7": the number is part of the name.
      parsed.restaurants.push(`${pair} ${tokens[i + 2]}`);
      i += 3;
    } else if (cueLength > 0 && i + cueLength < tokens.length && isKnownAllergen(phraseAt(tokens, i + cueLength, 1))) {
      i = readAvoidList(tokens, i + cueLength, parsed.avoid, false);
    } else if (NON_VEG_PAIRS.has(pair) || NON_VEG_WORDS.has(word)) {
      // Checked first, so the "veg" in "non veg" is never read as a veg diet.
      if (isNegatedAt(tokens, i)) parsed.diet = stricterDiet(parsed.diet ?? "veg", "veg");
      else parsed.nonVeg = true;
      i += NON_VEG_WORDS.has(word) ? 1 : 2;
    } else if (word === "vegan") {
      // Our data has no vegan diet: it is veg without dairy and egg, as in the profile and the chat.
      if (!isNegatedAt(tokens, i)) {
        parsed.diet = stricterDiet(parsed.diet ?? "veg", "veg");
        parsed.avoid.push("dairy", "egg");
      }
      i += 1;
    } else if (CHEAPEST_WORDS.has(word)) {
      parsed.cheapestFirst = true;
      i += 1;
    } else if (pair && Object.hasOwn(SPICE_WORDS, pair)) {
      applySpice(parsed, SPICE_WORDS[pair]);
      i += 2;
    } else if (ALLERGEN_BEFORE.has(word) && i + 1 < tokens.length && !isPunctuation(tokens[i + 1])) {
      let start = i + 1;
      if (tokens[start] === "to" && start + 1 < tokens.length && !isPunctuation(tokens[start + 1])) start += 1; // "allergic to X"
      i = readAvoidList(tokens, start, parsed.avoid, word === "allergic");
    } else if (ALLERGIES_ARE.has(pair) && i + 2 < tokens.length) {
      i = readAvoidList(tokens, i + 2, parsed.avoid, true);
    } else if (ALLERGEN_AFTER.has(tokens[i + 2]) && !isKnownAllergen([word]) && isKnownAllergen(tokens.slice(i, i + 2))) {
      // "tree nut allergy": a two-word allergen before the cue.
      parsed.avoid.push(pair);
      i += 3;
    } else if (i + 1 < tokens.length && ALLERGEN_AFTER.has(tokens[i + 1]) && isKnownAllergen([word])) {
      parsed.avoid.push(word);
      i += 2;
    } else if ((tokens[i + 1] === "allergy" || tokens[i + 1] === "allergies") && !isFillerWord(word)) {
      // "kiwi allergy": an allergy we cannot check. It is avoided (and warned about), never searched for.
      parsed.avoid.push(word);
      i += 2;
    } else if (tokens[i + 1] === "free" && !isFillerWord(word)) {
      // "sugar free" is not an allergen and our data cannot check it. It is noted,
      // and "sugar" is not searched for as a dish ("sugar free dessert" is a dessert).
      parsed.unchecked.push(`${word} free`);
      i += 2;
    } else if (pair && Object.hasOwn(CUISINE_WORDS, pair)) {
      CUISINE_WORDS[pair].forEach((c) => cuisines.add(c));
      i += 2;
    } else {
      readSingleWord(parsed, cuisines, word);
      i += 1;
    }
  }

  parsed.cuisines = [...cuisines];
  if (parsed.diet) parsed.nonVeg = false; // "veg and non veg": the stricter reading is the safe one
  return parsed;
}

function readSingleWord(parsed: ParsedQuery, cuisines: Set<Cuisine>, word: string): void {
  if (Object.hasOwn(CUISINE_WORDS, word)) CUISINE_WORDS[word].forEach((c) => cuisines.add(c));
  else if (Object.hasOwn(SPICE_WORDS, word)) applySpice(parsed, SPICE_WORDS[word]);
  else if (Object.hasOwn(DIET_WORDS, word)) parsed.diet = parsed.diet ? stricterDiet(parsed.diet, DIET_WORDS[word]) : DIET_WORDS[word];
  else if (/^\p{N}+$/u.test(word)) parsed.ignored.push(word);
  else if (!isFillerWord(word) && !ALLERGEN_AFTER.has(word)) parsed.dishWords.push(word);
}

/** A word that never names a food. */
function isFillerWord(word: string): boolean {
  return STOP_WORDS.has(word) || SENTENCE_WORDS.has(word);
}

/** "biryani" matches "biryanis" and "noodle" matches "noodles", without cutting words. */
export function sameWord(a: string, b: string): boolean {
  return a === b || a === `${b}s` || b === `${a}s` || a === `${b}es` || b === `${a}es`;
}
