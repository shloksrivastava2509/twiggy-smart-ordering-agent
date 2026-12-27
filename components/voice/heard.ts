// Repairs what speech recognition writes for "sau" (hundred). Listening in English, it hears
// "teen sau ke andar" as "teen jau", "teen jo" or even "theme song". The repair runs before
// the words are shown or sent, so the user sees what they said and the server reads the
// right amount.

const COUNT = "ek|dedh|do|dhai|teen|tin|char|chaar|paanch|panch|chhe|che|saat|aath|nau|[1-9]";

/** Not words that could follow a number for any other reason. */
const NEVER_A_WORD = new RegExp(`\\b(${COUNT})\\s+(?:jau|jao|sao|sou|sow|saw|shau|chau)\\b`, "gi");

/**
 * "jo" and "so" are real words ("mujhe do jo spicy ho": give me what is spicy), so they
 * are repaired only when words that follow an amount come next.
 */
const MAYBE_A_WORD = new RegExp(
  `\\b(${COUNT})\\s+(?:jo|joe|so|show)(?=\\s+(?:ke|k|se|tak|mein|rupees?|rupaye|rupay|rs|max|under)\\b)`,
  "gi",
);

/** English words that recognition writes for a Hindi number. */
const SOUNDS_LIKE: Readonly<Record<string, string>> = {
  theme: "teen", team: "teen", teem: "teen", teens: "teen", dean: "teen",
  though: "do", dough: "do", doe: "do",
  chart: "char", charge: "char",
  punch: "paanch", paunch: "paanch",
  chai: "chhe", chay: "chhe",
  sat: "saat", saath: "saat", start: "saat",
  art: "aath", aat: "aath",
  now: "nau", know: "nau",
  thai: "dhai", dead: "dedh",
};

/** "theme song" is an amount only right before "ke andar" or "rupaye": nothing else is said there. */
const ENGLISH_WORDS = new RegExp(
  `\\b(${COUNT}|${Object.keys(SOUNDS_LIKE).join("|")})\\s+(?:song|son|sun|sound|soul|so|saw|sow|show|jo|joe|sau)(?=\\s+(?:(?:ke|k)\\s+(?:andar|under|andhar)|rupees?|rupaye|rupay)\\b)`,
  "gi",
);

export function repairHeard(text: string): string {
  return text
    .replace(NEVER_A_WORD, "$1 sau")
    .replace(MAYBE_A_WORD, "$1 sau")
    .replace(ENGLISH_WORDS, (_, number: string) => `${SOUNDS_LIKE[number.toLowerCase()] ?? number} sau`);
}
