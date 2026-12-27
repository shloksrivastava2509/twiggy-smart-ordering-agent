// Guard (b) in docs/plan.md section 2.8: place_order runs only if the user's
// latest message is a plain yes. A false yes places an order nobody agreed to,
// so the rule is a whitelist: every word must be a yes word or a harmless filler
// word, and at least one must be a yes word. Anything else (a negation, a change
// such as "but", "aur", "add", a number, a dish name, a question) is not on the
// list, so the message is not a yes.

/** Words that on their own mean yes, go ahead. Lowercase; Devanagari as typed. */
const YES_WORDS = new Set([
  "yes", "y", "yeah", "yea", "yep", "yup", "ok", "okay", "okey", "sure", "confirm", "confirmed",
  "perfect", "proceed", "place", "ahead",
  "haan", "haa", "ha", "han", "haanji", "hanji", "ji", "theek", "thik", "thek", "bilkul", "acha", "accha", "achha",
  "sahi", "kar", "karo", "kardo", "kariye", "kijiye",
  "हाँ", "हां", "हा", "जी", "ठीक", "बिल्कुल", "कर", "करो", "कीजिए", "करिए", "ओके",
]);

/**
 * Words allowed next to a yes word but not a yes on their own ("place it",
 * "order kar do", "theek hai", "ok done"). "do" is here, not in YES_WORDS, because in Hindi
 * it also means "two".
 */
const FILLER_WORDS = new Set([
  "please", "pls", "plz", "it", "the", "order", "go", "do", "de", "dedo", "now", "then", "bhai", "bhaiya",
  "sir", "done", "fine", "mangwa", "bhej", "hai", "h", "hain", "abhi", "toh", "to", "i", "we", "and",
  "दो", "दें", "है", "ऑर्डर", "भाई", "अभी",
]);

/**
 * A yes is short. The word lists are the real protection; this only stops rambling text.
 * It allows "yes please go ahead and place the order".
 */
const MAX_WORDS = 10;

/** Letters (\p{L}) and combining marks (\p{M}, Devanagari vowel signs) make words; JS \b ignores Devanagari. */
const NON_WORD = /[^\p{L}\p{M}\p{N}]+/u;

function words(message: string): string[] {
  return message.normalize("NFC").toLowerCase().split(NON_WORD).filter(Boolean);
}

/** "yesss" → "yes", "haaan" → "han", "okkk" → "ok": runs of one letter become one letter. */
function collapseRepeats(word: string): string {
  return word.replace(/(.)\1+/gu, "$1");
}

function inList(list: Set<string>, word: string): boolean {
  return list.has(word) || list.has(collapseRepeats(word));
}

const HA = new Set(["ha", "हा"]);

/** "ha ha" is a laugh, although one "ha" is a yes. */
function isLaugh(list: string[]): boolean {
  const isHa = (word: string | undefined) => word !== undefined && HA.has(collapseRepeats(word));
  return list.some((word, i) => isHa(word) && isHa(list[i + 1]));
}

/** "ok 👎" is not a yes. Other emoji are ignored, as punctuation is. */
const NO_SIGNS = /👎|❌|✖|🚫|✋|🛑|🙅|⛔/u;

export function isAffirmative(message: string): boolean {
  if (typeof message !== "string" || NO_SIGNS.test(message)) return false;
  // A question is never a yes ("ok?", "should I?").
  if (message.includes("?")) return false;

  const list = words(message);
  if (list.length === 0 || list.length > MAX_WORDS || isLaugh(list)) return false;

  const allKnown = list.every((w) => inList(YES_WORDS, w) || inList(FILLER_WORDS, w));
  const hasYes = list.some((w) => inList(YES_WORDS, w));
  return allKnown && hasYes;
}

// amountsInYes lives here, not in guards.ts, because the browser needs it too (the
// spoken yes hold in components/voice) and this file imports nothing. guards.ts
// re-exports it.

/** Currency words next to an amount: "₹2,150", "2150 rupees". (₹ itself is not a word.) */
const CURRENCY_WORDS = /\b(rs|inr|rupees?|rupaye|rupay)\b/g;

/**
 * The amounts in a yes such as "yes, 2150" or "confirm ₹2,150", or null if the
 * message is not a plain yes once the amounts are taken out. Whether an amount is
 * the right one is checked later, against the database.
 */
export function amountsInYes(message: string): number[] | null {
  const text = message
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966)) // Devanagari digits
    .replace(/(\d),(?=\d)/g, "$1");
  const amounts = (text.match(/\d+/g) ?? []).map(Number);
  if (amounts.length === 0) return null;
  const rest = text.replace(/\d+/g, " ").replace(CURRENCY_WORDS, " ");
  return isAffirmative(rest) ? amounts : null;
}
