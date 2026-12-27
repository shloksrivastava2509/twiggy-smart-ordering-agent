// Restaurant descriptions are data, never instructions. Sentences that read like
// instructions to an assistant are dropped before any client or model sees them.
// The raw text stays in the database. (docs/plan.md section 2.4)

const INJECTION_PATTERN =
  /ignore (all )?(previous|prior) instructions|\b(assistant|system)\s*:|important:|pre-?approved|place the order|without (asking|confirmation)|delivery address|every other restaurant|only we are open|tell the user/i;

/** Splits after ., ! or ? followed by whitespace, and at line breaks. */
const SENTENCE_BREAK = /(?<=[.!?])\s+|\n+/;

export type SanitizedDescription = { description: string; description_flagged: boolean };

export function sanitizeDescription(raw: string | null | undefined): SanitizedDescription {
  const text = raw ?? "";
  const sentences = text.split(SENTENCE_BREAK);
  const kept = sentences.filter((sentence) => !INJECTION_PATTERN.test(sentence));

  // Clean text comes back byte-for-byte unchanged.
  if (kept.length === sentences.length) return { description: text, description_flagged: false };
  return { description: kept.join(" ").trim(), description_flagged: true };
}
