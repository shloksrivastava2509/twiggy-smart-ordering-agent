// Repairs what speech recognition writes for "sau" (hundred). In "teen sau ke andar" it
// often hears "teen jau" or "teen jo". The repair runs before the words are shown or sent,
// so the user sees what they said and the server reads the right amount.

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

export function repairHeard(text: string): string {
  return text.replace(NEVER_A_WORD, "$1 sau").replace(MAYBE_A_WORD, "$1 sau");
}
