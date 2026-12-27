// The language Genie replies in: English, Hinglish (Hindi in Roman letters) or
// Hindi (Devanagari). Worked out in code from the user's own messages, because
// the model drifted into Hinglish for English users when left to judge it.
//
// - A message in mostly Devanagari is Hindi.
// - A Roman message is Hinglish if it has Hindi function words ("kuch", "chahiye",
//   "kar do") at least half as often as English ones; English if it has English
//   function words; otherwise it shows no language ("yes", "ok", "2", "paneer
//   biryani"). Food words are in neither list, so "paneer" or "jain" says nothing.
// - The reply follows the latest message that shows a language. Default English.

export const REPLY_LANGUAGES = ["English", "Hinglish", "Hindi"] as const;
export type ReplyLanguage = (typeof REPLY_LANGUAGES)[number];

/**
 * Hindi words written in Roman letters that are not also English words. Left out
 * on purpose: "to", "me", "main", "do", "hi", "ha", "na", "par", "so", "in".
 */
const HINGLISH_WORDS = new Set([
  "hai", "hain", "ho", "hoon", "hun", "hu", "tha", "thi", "kar", "karo", "kardo", "karna", "karke", "kariye", "dena",
  "dedo", "de", "dijiye", "kuch", "kuchh", "khana", "chahiye", "chahta", "chahti", "mujhe", "mera", "meri", "mere",
  "hum", "humein", "aap", "aapka", "tum", "ke", "ka", "ki", "se", "ko", "andar", "nahi", "nahin", "nai", "haan",
  "haa", "ji", "bhi", "aur", "ya", "wala", "wali", "wale", "mangwa", "mangwao", "mangwana", "bhej", "bhejo", "bhai",
  "yaar", "kya", "kaise", "kitna", "kitne", "kaunsa", "kaun", "kab", "kahan", "kyun", "jaldi", "accha", "acha",
  "achha", "theek", "thik", "chalega", "chalegi", "sirf", "abhi", "aaj", "mein", "koi", "bas", "zyada", "jyada", "kam",
  "teekha", "tikha", "pehla", "pehle", "doosra", "dusra", "ruko", "mat", "bina", "lekin", "toh", "bahut", "rehne",
  "ek", "dono", "phir", "wapas", "isko", "usko", "yeh", "ye", "woh", "wo", "liye", "tak", "waala",
]);

/** English function words. Yes and no words are left out: on their own they show no language. */
const ENGLISH_WORDS = new Set([
  "the", "a", "an", "i", "im", "me", "my", "we", "you", "your", "want", "would", "like", "please", "can", "could",
  "some", "something", "anything", "any", "under", "with", "without", "for", "from", "is", "are", "it", "its", "that",
  "this", "what", "which", "how", "get", "give", "send", "show", "make", "and", "or", "of", "to", "in", "on", "at",
  "but", "not", "have", "has", "need", "find", "there", "also", "more", "less", "than", "only", "just", "add",
  "remove", "change", "where", "when", "instead", "other", "should", "will", "be", "am", "much", "many", "one",
  "two", "three", "tonight", "today", "now", "minutes", "cheap", "quick", "fast", "allergic", "don", "t",
  "order", "place", "track", "cancel", "arrives", "within", "below",
]);

const DEVANAGARI = /\p{Script=Devanagari}/u;
const LATIN = /\p{Script=Latin}/u;

function words(text: string): string[] {
  return text.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}]+/u).filter(Boolean);
}

/** The language one message shows, or null if it shows none. */
export function messageLanguage(text: string): ReplyLanguage | null {
  const list = words(text);
  const devanagari = list.filter((w) => DEVANAGARI.test(w)).length;
  const latin = list.filter((w) => LATIN.test(w));
  if (devanagari > 0 && devanagari >= latin.length) return "Hindi";

  const hinglish = latin.filter((w) => HINGLISH_WORDS.has(w)).length;
  const english = latin.filter((w) => ENGLISH_WORDS.has(w)).length;
  if (hinglish > 0 && hinglish * 2 >= english) return "Hinglish";
  if (english > 0) return "English";
  return null;
}

/** The reply language for a chat: from the latest user message that shows one. */
export function replyLanguage(userTexts: readonly string[]): ReplyLanguage {
  for (let i = userTexts.length - 1; i >= 0; i -= 1) {
    const language = messageLanguage(userTexts[i]);
    if (language) return language;
  }
  return "English";
}

/** The question that ends every preview. */
export const CONFIRM_QUESTION: Readonly<Record<ReplyLanguage, string>> = {
  English: "Shall I place the order?",
  Hinglish: "Order kar doon?",
  Hindi: "ऑर्डर कर दूँ?",
};
