// "teen sau" -> "300": amounts said in words, so a spoken "teen sau ke andar" sets the
// same limit as a typed "300 ke andar". Speech recognition often writes the words.
// Only whole hundreds and thousands are read, with an optional "pachaas" (50): a small
// number on its own ("do", "teen") is nearly always a count of dishes, or "do" the verb.

const COUNTS: Readonly<Record<string, number>> = {
  ek: 1, dedh: 1.5, do: 2, dhai: 2.5, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, chhah: 6, che: 6,
  saat: 7, aath: 8, nau: 9,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  एक: 1, डेढ़: 1.5, दो: 2, ढाई: 2.5, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, छः: 6, सात: 7, आठ: 8, नौ: 9,
};
const SCALES: Readonly<Record<string, number>> = {
  sau: 100, hundred: 100, सौ: 100,
  hazaar: 1000, hazar: 1000, thousand: 1000, हजार: 1000, हज़ार: 1000,
};
/** "saadhe teen sau" is three and a half hundred, 350. */
const AND_A_HALF = "saadhe|sadhe|साढ़े";
const FIFTY = "pachaas|pachas|fifty|पचास";

const oneOf = (words: Readonly<Record<string, number>>) => Object.keys(words).map((word) => word.normalize("NFC")).join("|");
const byWord = (words: Readonly<Record<string, number>>) =>
  new Map(Object.entries(words).map(([word, value]) => [word.normalize("NFC"), value]));
const COUNT_OF = byWord(COUNTS);
const SCALE_OF = byWord(SCALES);

/** Whole words only. \b does not know Devanagari, so the letters on each side are checked. */
const AMOUNT = new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}])(?:(${AND_A_HALF.normalize("NFC")})\\s+)?(${oneOf(COUNTS)}|[1-9])[\\s-]+(${oneOf(SCALES)})(?:\\s+(?:and\\s+)?(${FIFTY}))?(?![\\p{L}\\p{M}\\p{N}])`,
  "gu",
);

/** Expects lowercase text in NFC form, as both callers make it. */
export function spokenNumbersToDigits(text: string): string {
  return text.replace(AMOUNT, (_, half: string | undefined, count: string, scale: string, fifty?: string) => {
    const times = (COUNT_OF.get(count) ?? Number(count)) + (half ? 0.5 : 0);
    return String(times * SCALE_OF.get(scale)! + (fifty ? 50 : 0));
  });
}
