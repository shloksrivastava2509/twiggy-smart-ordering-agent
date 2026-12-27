// Allergen rules from docs/plan.md section 2.4.
//
// Users name allergens in their own words ("nuts and dairy", "moongphali", "दूध").
// normalizeAllergens turns them into the dataset's tags. Anything it cannot map is
// kept as an "unverifiable" allergen, never dropped: the tools then warn about it,
// and fish (which the dataset does not tag) is blocked by dish name and kitchen.

export const ALLERGEN_TAGS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
export type AllergenTag = (typeof ALLERGEN_TAGS)[number];

/** known: dataset tags we can check. unverifiable: lowercase words we cannot check. */
export type AllergenSet = { known: AllergenTag[]; unverifiable: string[] };

/** The unverifiable allergen that has a keyword rule (plan 2.4). */
export const FISH = "fish";

/**
 * Phrase (lowercase, single-spaced) to tags. A value outside ALLERGEN_TAGS
 * ("fish") is an unverifiable allergen with a canonical name.
 * Lookups also try the phrase with a plural "s" or "es" removed, so plurals
 * need no entry of their own.
 */
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  // Canonical tags
  dairy: ["dairy"],
  gluten: ["gluten"],
  soy: ["soy"],
  peanut: ["peanut"],
  "tree nut": ["tree_nut"],
  treenut: ["tree_nut"],
  egg: ["egg"],
  shellfish: ["shellfish"],
  "shell fish": ["shellfish"],

  // Nuts
  nut: ["peanut", "tree_nut"],
  groundnut: ["peanut"],
  "ground nut": ["peanut"],
  moongphali: ["peanut"],
  moongfali: ["peanut"],
  mungfali: ["peanut"],
  "peanut butter": ["peanut"],
  मूंगफली: ["peanut"],
  मूँगफली: ["peanut"],
  cashew: ["tree_nut"],
  "cashew nut": ["tree_nut"],
  kaju: ["tree_nut"],
  almond: ["tree_nut"],
  badam: ["tree_nut"],
  pista: ["tree_nut"],
  pistachio: ["tree_nut"],
  walnut: ["tree_nut"],
  akhrot: ["tree_nut"],
  hazelnut: ["tree_nut"],
  pecan: ["tree_nut"],
  "pine nut": ["tree_nut"],
  macadamia: ["tree_nut"],
  "macadamia nut": ["tree_nut"],
  "brazil nut": ["tree_nut"],
  "dry fruit": ["tree_nut"],
  काजू: ["tree_nut"],
  बादाम: ["tree_nut"],
  पिस्ता: ["tree_nut"],
  अखरोट: ["tree_nut"],

  // Dairy
  milk: ["dairy"],
  lactose: ["dairy"],
  paneer: ["dairy"],
  cheese: ["dairy"],
  ghee: ["dairy"],
  curd: ["dairy"],
  dahi: ["dairy"],
  butter: ["dairy"],
  cream: ["dairy"],
  yogurt: ["dairy"],
  yoghurt: ["dairy"],
  buttermilk: ["dairy"],
  whey: ["dairy"],
  casein: ["dairy"],
  khoya: ["dairy"],
  mawa: ["dairy"],
  doodh: ["dairy"],
  dudh: ["dairy"],
  makhan: ["dairy"],
  makkhan: ["dairy"],
  malai: ["dairy"],
  दूध: ["dairy"],
  पनीर: ["dairy"],
  घी: ["dairy"],
  दही: ["dairy"],
  मक्खन: ["dairy"],
  मलाई: ["dairy"],

  // Egg
  eggless: ["egg"],
  anda: ["egg"],
  ande: ["egg"],
  अंडा: ["egg"],
  अंडे: ["egg"],
  अण्डा: ["egg"],

  // Gluten
  wheat: ["gluten"],
  maida: ["gluten"],
  atta: ["gluten"],
  gehun: ["gluten"],
  // Coeliac disease means no gluten.
  celiac: ["gluten"],
  coeliac: ["gluten"],
  barley: ["gluten"],
  rye: ["gluten"],
  semolina: ["gluten"],
  suji: ["gluten"],
  sooji: ["gluten"],
  rava: ["gluten"],
  गेहूं: ["gluten"],
  गेहूँ: ["gluten"],
  मैदा: ["gluten"],
  आटा: ["gluten"],

  // Soy
  soya: ["soy"],
  soybean: ["soy"],
  soyabean: ["soy"],
  "soy sauce": ["soy"],
  "soya sauce": ["soy"],
  tofu: ["soy"],
  सोया: ["soy"],

  // Shellfish and seafood
  prawn: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  lobster: ["shellfish"],
  crustacean: ["shellfish"],
  clam: ["shellfish"],
  mussel: ["shellfish"],
  oyster: ["shellfish"],
  squid: ["shellfish"],
  // Molluscs (clams, mussels, squid) are counted as shellfish, the dataset's only seafood tag.
  mollusc: ["shellfish"],
  mollusk: ["shellfish"],
  jhinga: ["shellfish"],
  jheenga: ["shellfish"],
  झींगा: ["shellfish"],
  seafood: ["shellfish", FISH],
  "sea food": ["shellfish", FISH],

  // Fish (not tagged in the dataset, so unverifiable)
  fish: [FISH],
  meen: [FISH],
  machli: [FISH],
  machhi: [FISH],
  machhli: [FISH],
  मछली: [FISH],
  finfish: [FISH],
  // Kinds of fish. Each one means the fish rule applies (plan 2.4).
  pomfret: [FISH],
  surmai: [FISH],
  rawas: [FISH],
  bangda: [FISH],
  tuna: [FISH],
  salmon: [FISH],
  anchovy: [FISH],
  // The plural rule below only strips "s" or "es", which turns "anchovies" into "anchovie".
  anchovies: [FISH],
  sardine: [FISH],
  cod: [FISH],
};

/** Words in a dish name that mean it is fish. Substring match: over-blocking is the safe side. */
const FISH_NAME_KEYWORDS = [
  "fish", "meen", "machli", "machhi", "machhli", "pomfret", "surmai", "rawas", "bangda", "tuna", "salmon", "मछली",
  "anchov", "sardine",
];

/** Restaurants of this cuisine are treated as a shared fish kitchen. */
const SEAFOOD_CUISINE = "seafood";

/**
 * Words that carry no allergen ("allergic to peanuts", "gluten free", "no nuts").
 * The second and third lines are the rest of a sentence such as "I'm severely
 * allergic to peanuts" or "my son has a mild lactose intolerance". Only words
 * that can never be a food belong here: an unknown word that might be a food
 * ("kiwi") must stay, so it is kept as an unverifiable allergen. "food" is not
 * here, because "sea food" must still be read as seafood.
 */
const FILLER_WORDS = new Set([
  "allergy", "allergies", "allergic", "allergen", "allergens", "intolerance", "intolerant",
  "free", "no", "not", "without", "avoid", "to", "of", "product", "products",
  "i", "im", "m", "am", "is", "are", "was", "be", "been", "have", "has", "had", "a", "an", "the", "my", "me",
  "he", "she", "we", "they", "our", "his", "her", "their", "son", "daughter", "child", "wife", "husband",
  "very", "really", "severely", "severe", "highly", "extremely", "mildly", "mild", "slightly", "too", "also",
  "all", "any", "kind", "kinds", "type", "types", "sensitive", "sensitivity", "please",
  "se", "ki", "ka", "ke", "nahi", "nahin", "से", "की", "का", "के", "नहीं", "एलर्जी",
]);

/** Whole answers that mean "I have no allergies". Compared before any splitting, so "n/a" works. */
const NO_ALLERGY_ANSWERS = new Set([
  "none", "nil", "na", "n/a", "nothing", "nope", "kuch nahi", "kuch nahin", "koi nahi", "koi nahin", "कुछ नहीं", "कोई नहीं",
]);

/** Words that separate two allergens in one phrase ("nuts and dairy"). */
const CONJUNCTIONS = new Set(["and", "or", "aur", "n", "और", "या"]);

/** Characters that separate allergens. "।" is the Devanagari full stop. */
const GROUP_SEPARATORS = /[,;/&+|\n।]+/;

/**
 * Letters (\p{L}) and combining marks (\p{M}, which Devanagari vowel signs are)
 * form words. JavaScript's \b only knows ASCII letters, so it cannot be used here.
 */
const NON_WORD = /[^\p{L}\p{M}\p{N}]+/u;

const KNOWN_TAG_SET: ReadonlySet<string> = new Set(ALLERGEN_TAGS);

export function isAllergenTag(value: string): value is AllergenTag {
  return KNOWN_TAG_SET.has(value);
}

function isNoAllergyAnswer(text: string): boolean {
  const answer = text.normalize("NFC").toLowerCase().trim().replace(/[.!।]+$/, "");
  return NO_ALLERGY_ANSWERS.has(answer);
}

/** Splits free text into word groups, one group per allergen the user named. */
function splitIntoWordGroups(text: string): string[][] {
  const groups: string[][] = [];
  for (const part of text.normalize("NFC").toLowerCase().split(GROUP_SEPARATORS)) {
    let current: string[] = [];
    for (const word of part.split(NON_WORD)) {
      if (word === "" || FILLER_WORDS.has(word)) continue;
      if (CONJUNCTIONS.has(word)) {
        groups.push(current);
        current = [];
      } else {
        current.push(word);
      }
    }
    groups.push(current);
  }
  return groups.filter((group) => group.length > 0);
}

/**
 * Looks a phrase up, then retries without a plural ending. The stripped form is
 * only used for the lookup, so a word like "hummus" is never shortened in output.
 */
function lookupAlias(phrase: string): readonly string[] | undefined {
  const candidates = [phrase];
  if (phrase.endsWith("es")) candidates.push(phrase.slice(0, -2));
  if (phrase.endsWith("s")) candidates.push(phrase.slice(0, -1));
  // hasOwn, so words like "constructor" do not hit Object.prototype.
  const match = candidates.find((candidate) => Object.hasOwn(ALIASES, candidate));
  return match === undefined ? undefined : ALIASES[match];
}

/** True if two words together name one allergen: "tree nuts", "peanut butter". */
export function isTwoWordAllergen(first: string, second: string): boolean {
  return lookupAlias(`${first} ${second}`) !== undefined;
}

/**
 * Maps one word group to tags, matching two-word phrases before single words.
 * If any word is unknown, the whole group is also kept as unverifiable.
 */
function resolveWordGroup(words: string[]): { tags: string[]; unverifiable: string | null } {
  const tags: string[] = [];
  let hasUnknownWord = false;
  let i = 0;
  while (i < words.length) {
    const pair = i + 1 < words.length ? lookupAlias(`${words[i]} ${words[i + 1]}`) : undefined;
    if (pair) {
      tags.push(...pair);
      i += 2;
      continue;
    }
    const single = lookupAlias(words[i]);
    if (single) tags.push(...single);
    else hasUnknownWord = true;
    i += 1;
  }
  return { tags, unverifiable: hasUnknownWord ? words.join(" ") : null };
}

/** Turns user words (or stored tags) into known tags plus unverifiable allergens. */
export function normalizeAllergens(inputs: readonly string[]): AllergenSet {
  const known = new Set<string>();
  const unverifiable = new Set<string>();

  for (const input of inputs) {
    if (typeof input !== "string" || isNoAllergyAnswer(input)) continue;
    for (const words of splitIntoWordGroups(input)) {
      const resolved = resolveWordGroup(words);
      for (const tag of resolved.tags) {
        if (isAllergenTag(tag)) known.add(tag);
        else unverifiable.add(tag);
      }
      if (resolved.unverifiable) unverifiable.add(resolved.unverifiable);
    }
  }

  return {
    known: ALLERGEN_TAGS.filter((tag) => known.has(tag)),
    unverifiable: [...unverifiable],
  };
}

/** Union of several sets, e.g. profile and session allergens. Never removes anything. */
export function combineAllergens(...sets: AllergenSet[]): AllergenSet {
  return normalizeAllergens(sets.flatMap((set) => [...set.known, ...set.unverifiable]));
}

export function hasFishAllergy(avoid: AllergenSet): boolean {
  return avoid.unverifiable.includes(FISH);
}

export type DishAllergenCheck = {
  /** True if the dish must not be offered or added. */
  blocked: boolean;
  /** Tagged allergens the dish contains that the user avoids. */
  conflicts: AllergenTag[];
  /** True if blocked by the fish rule (error code UNVERIFIABLE_ALLERGEN_RISK). */
  fishRisk: boolean;
  /** The user's allergens the data cannot check; shown as a warning. */
  unverified: string[];
  /** Plain-words reasons, e.g. "contains peanut". */
  reasons: string[];
};

export type AllergenDish = { name: string; allergens: readonly string[] };

export function allergenLabel(tag: AllergenTag): string {
  return tag.replace("_", " ");
}

function looksLikeFish(dishName: string, restaurantCuisine: string): boolean {
  const name = dishName.normalize("NFC").toLowerCase();
  if (restaurantCuisine.trim().toLowerCase() === SEAFOOD_CUISINE) return true;
  return FISH_NAME_KEYWORDS.some((keyword) => name.includes(keyword));
}

/** Whether a dish is blocked for someone avoiding `avoid`, and why. */
export function checkDishAllergens(
  dish: AllergenDish,
  restaurantCuisine: string,
  avoid: AllergenSet,
): DishAllergenCheck {
  // Dish tags go through the same normaliser, so a stray "Nuts" in the data still matches.
  const dishTags = normalizeAllergens(dish.allergens).known;
  const conflicts = dishTags.filter((tag) => avoid.known.includes(tag));
  const fishRisk = hasFishAllergy(avoid) && looksLikeFish(dish.name, restaurantCuisine);

  const reasons = conflicts.map((tag) => `contains ${allergenLabel(tag)}`);
  if (fishRisk) reasons.push("may contain fish (fish dish or seafood kitchen; fish is not tagged in our data)");

  return {
    blocked: conflicts.length > 0 || fishRisk,
    conflicts,
    fishRisk,
    unverified: [...avoid.unverifiable],
    reasons,
  };
}
