// Reads a list of allergens out of split text: "peanuts, gluten and tree nuts".
// Used for the user's chat messages (lib/genie/session.ts) and for search text
// (query.ts), so both read the same list the same way.

import { FISH, isTwoWordAllergen, normalizeAllergens } from "./allergens";

/** Words that join two allergens. A comma also does, where the rules below allow it. */
const LIST_JOINERS = new Set(["and", "or", "aur", "ya", "n", "nor", "और", "या"]);

/** Words inside a list that name nothing: "both peanuts and dairy", "all the nuts", "dairy products", "no peanuts, no dairy". */
const SKIP_WORDS = new Set(["both", "all", "the", "any", "dono", "product", "products", "no"]);

/**
 * Words that show a food is a dish the user wants, not one more allergen:
 * "allergic to soy, paneer tikka please". Our menu's dish words, other common
 * ones, and the Hindi words for "I want" and "show me".
 * tests/unit/allergen-list.test.ts checks every dish name on the menu.
 */
const DISH_WORDS = new Set([
  "aloo", "bhaji", "bhature", "bhel", "bhurji", "biryani", "biryanis", "bowl", "brownie", "burger", "butter", "cake", "chaap", "chaat",
  "chicken", "chikki", "chilli", "chili", "chole", "chutney", "curry", "dabeli", "dal", "dosa", "dosas", "dum", "fried",
  "fry", "grilled", "halwa", "hakka", "idli", "kadai", "kathi", "kebab", "kheer", "khichdi", "kofta", "korma", "lassi", "makhani",
  "manchurian", "masala", "matar", "momo", "momos", "mutton", "naan", "noodles", "omelette", "pakoda", "palak", "paratha",
  "pasta", "pav", "pizza", "pulao", "puri", "raita", "rice", "roll", "rolls", "roti", "salad", "sambar", "samosa",
  "sandwich", "shahi", "soup", "thali", "tikka", "toast", "upma", "vada", "wrap",
  "chahiye", "dikhao", "khana", "mangwao", "mangwa", "bhejo", "lao",
]);

export type ListRules = {
  /** The cue names an allergy ("allergic to X"), not only something to leave out ("no X"). */
  isAllergy: boolean;
  /** Take the first word even if it is not a known allergen ("allergic to kiwi"). */
  firstMayBeUnknown: boolean;
  /** After an allergy cue: take an unknown word after "and" ("allergic to peanuts and mustard"). */
  unknownAfterAnd: boolean;
};

export type AllergenList = {
  found: string[];
  /** The index just after the last allergen. */
  end: number;
};

/** True if the words are a clean allergen name (a dataset tag, or fish), with nothing unknown. */
export function isKnownAllergen(words: string[]): boolean {
  const set = normalizeAllergens([words.join(" ")]);
  return set.unverifiable.every((u) => u === FISH) && set.known.length + set.unverifiable.length > 0;
}

/** The phrase at i, read forward (step 1) or backward (-1): two words if they form one allergen ("tree nuts"), else one. */
export function phraseAt(tokens: string[], i: number, step: 1 | -1): string[] {
  const pair = step === 1 ? tokens.slice(i, i + 2) : tokens.slice(Math.max(0, i - 1), i + 1);
  const isPair =
    pair.length === 2 && (isTwoWordAllergen(pair[0], pair[1]) || (!isKnownAllergen([tokens[i]]) && isKnownAllergen(pair)));
  return isPair ? pair : [tokens[i]];
}

/** Words that tie an allergen to an allergy stated earlier in the sentence: "... and my wife to eggs", "but also dairy". */
const LINK_WORDS = new Set(["to", "also"]);

/**
 * Known allergens anywhere in the words, for a sentence that names an allergy but not right
 * beside the allergen ("peanuts se mujhe allergy hai"). `onlyLinked` takes only those after a
 * link word. An allergen in a dish name ("paneer tikka") is an order, so it never counts.
 */
export function knownAllergensIn(tokens: string[], onlyLinked: boolean): string[] {
  const found: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const phrase = isTwoWordAllergen(tokens[i], tokens[i + 1] ?? "") ? tokens.slice(i, i + 2) : [tokens[i]];
    if (!isKnownAllergen(phrase)) continue;
    const isDish = DISH_WORDS.has(tokens[i + phrase.length]);
    if (!isDish && (!onlyLinked || LINK_WORDS.has(tokens[i - 1]))) found.push(phrase.join(" "));
    i += phrase.length - 1;
  }
  return found;
}

/** What separates two phrases: at least a comma or a joiner, or both (", and"). `next` is where the second one starts. */
type Gap = { next: number; comma: boolean; joiner: boolean };

/** The gap starting at i, or null if the list ends here. */
function gapAt(tokens: string[], i: number, step: 1 | -1): Gap | null {
  const gap: Gap = { next: i, comma: false, joiner: false };
  for (;;) {
    const token = tokens[gap.next] ?? "";
    if (LIST_JOINERS.has(token)) gap.joiner = true;
    else if (token === ",") gap.comma = true;
    else if (!SKIP_WORDS.has(token)) break;
    gap.next += step;
  }
  return gap.comma || gap.joiner ? gap : null;
}

function skipWords(tokens: string[], start: number, step: 1 | -1): number {
  let i = start;
  while (SKIP_WORDS.has(tokens[i])) i += step;
  return i;
}

/** The sentence ends at i. Search text marks its end with "."; a chat message is split into sentences first. */
function isSentenceEnd(tokens: string[], i: number): boolean {
  return tokens[i] === undefined || tokens[i] === ".";
}

/** Reads the list from `start`, away from the cue: forward (step 1) or backward (-1). */
export function readAllergenList(tokens: string[], start: number, step: 1 | -1, rules: ListRules): AllergenList {
  const first = skipWords(tokens, start, step);
  if (isSentenceEnd(tokens, first) || tokens[first] === ",") return { found: [], end: start };
  return rules.isAllergy ? readAllergyList(tokens, first, step, rules) : readAvoidedList(tokens, first, step, rules.firstMayBeUnknown);
}

/**
 * After "allergic to": the user is listing allergies, so the list goes on across commas.
 * After a comma a phrase counts only if it is a known allergen and no dish word follows.
 * Unknown words after a comma are held back: "peanuts, sesame and dairy" is a list,
 * "peanuts, something nice" is not, and only a known allergen further on tells them apart.
 */
function readAllergyList(tokens: string[], start: number, step: 1 | -1, rules: ListRules): AllergenList {
  const found: string[] = [];
  let heldBack: string[] = [];
  let end = start;
  let i = start;
  let gapBefore: Gap | null = null; // null for the first phrase, next to the cue

  while (!isSentenceEnd(tokens, i)) {
    const phrase = phraseAt(tokens, i, step);
    const after = i + step * phrase.length;
    const gap = gapAt(tokens, after, step);
    const dishFollows = DISH_WORDS.has(tokens[after]);

    if (isKnownAllergen(phrase)) {
      if (gapBefore?.comma && dishFollows) break;
    } else {
      const isDish = DISH_WORDS.has(phrase[0]) || dishFollows;
      const afterAnd = gapBefore !== null && !gapBefore.comma && heldBack.length === 0;
      const accepted = gapBefore === null ? rules.firstMayBeUnknown : afterAnd && rules.unknownAfterAnd && !isDish;
      if (!accepted) {
        if (gapBefore === null || !gap || isDish) break;
        heldBack.push(phrase.join(" "));
        i = gap.next;
        gapBefore = gap;
        continue;
      }
    }
    found.push(...heldBack, phrase.join(" "));
    heldBack = [];
    end = after;
    if (!gap) break;
    i = gap.next;
    gapBefore = gap;
  }
  return { found, end };
}

/**
 * After "no" or "without", or before "nahi": what follows a comma may be the order
 * ("no peanuts, paneer tikka"). So the list goes on across commas only if every item is
 * a known allergen standing alone, and "or" / "and" comes before the last one or the
 * sentence ends with it. An item followed by a dish is left out, with all after it.
 * Read backward ("peanut, dairy aur soy nahi"), the joiner comes first and is required:
 * "paneer, peanut nahi" is an order.
 */
function readAvoidedList(tokens: string[], start: number, step: 1 | -1, firstMayBeUnknown: boolean): AllergenList {
  const first = phraseAt(tokens, start, step);
  const firstIsKnown = isKnownAllergen(first);
  if (!firstIsKnown && !firstMayBeUnknown) return { found: [], end: start };

  const list: AllergenList = { found: [first.join(" ")], end: start + step * first.length };
  let waiting: AllergenList = { found: [], end: list.end }; // known items, until the list proves to be one
  const acceptWaiting = () => {
    list.found.push(...waiting.found);
    list.end = waiting.end;
    waiting = { found: [], end: list.end };
  };

  let sawJoiner = false;
  let gap = gapAt(tokens, list.end, step);
  while (gap && !isSentenceEnd(tokens, gap.next)) {
    if (gap.comma && !firstIsKnown) break;
    // Forward, a joiner closes the list, so a later comma starts something else. Backward, it opens it.
    if (!gap.joiner && sawJoiner === (step === 1)) break;
    sawJoiner ||= gap.joiner;

    const phrase = phraseAt(tokens, gap.next, step);
    if (!isKnownAllergen(phrase)) return list; // not a list of allergens: what was waiting is an order
    const after = gap.next + step * phrase.length;
    gap = gapAt(tokens, after, step);
    const standsAlone = sawJoiner ? !DISH_WORDS.has(tokens[after]) : gap !== null || isSentenceEnd(tokens, after);
    if (!standsAlone) break;
    waiting.found.push(phrase.join(" "));
    waiting.end = after;
    if (sawJoiner) acceptWaiting();
  }
  acceptWaiting();
  return list;
}

/**
 * "allergies: peanut & dairy" → "allergies are peanut and dairy", because splitting into
 * words drops these signs. A dash counts only after "allergies" on its own: "peanut
 * allergy - paneer tikka please" is an order.
 */
export function spellOutListSigns(text: string): string {
  return text
    .replace(/&/g, " and ")
    .replace(/(allergy|allergies)\s*:/gi, "$1 are ")
    .replace(/(^|[.!?,;।\n]\s*|\b(?:my|meri|food|known)\s+)(allergy|allergies)\s*[-–—]\s+/gi, "$1$2 are ");
}
