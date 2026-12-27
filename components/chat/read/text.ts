// The words of a message: its text, its language, and its paragraphs with **bold**
// marked, so the reply can be shown without rendering any HTML from the model.

import { isTextUIPart, type UIMessage } from "ai";
import { messageLanguage } from "@/lib/genie/language";

/** The text parts of a message, joined. */
export function messageText(message: UIMessage): string {
  return message.parts
    .filter(isTextUIPart)
    .map((part) => part.text)
    .join("\n")
    .trim();
}

/** The `lang` attribute for a text: hi (Devanagari), hi-Latn (Hinglish) or en. */
export function langOf(text: string): string {
  const language = messageLanguage(text);
  if (language === "Hindi") return "hi";
  if (language === "Hinglish") return "hi-Latn";
  return "en";
}

/** A run of text, bold or not. */
export type Run = { text: string; bold: boolean };

/** One line of a paragraph, as runs. Markdown list marks are kept as a bullet. */
export type Line = Run[];

/**
 * Paragraphs (split at blank lines), each a list of lines, each a list of runs.
 * "**x**" becomes a bold run; "# " heading marks and "* "/"- " bullets become plain
 * text or "• ". Nothing else is interpreted.
 */
export function paragraphs(text: string): Line[][] {
  return text
    .split(/\n\s*\n/)
    .map((block) =>
      block
        .split("\n")
        .map((line) => line.replace(/^\s*#{1,6}\s+/, "").replace(/^\s*[-*+]\s+/, "• ").trimEnd())
        .filter((line) => line.trim() !== "")
        .map(runs),
    )
    .filter((block) => block.length > 0);
}

/** "a **b** c" becomes [a ][b, bold][ c]. An unclosed "**" stays as text. */
export function runs(line: string): Run[] {
  const parts = line.split(/\*\*(.+?)\*\*/g);
  return parts
    .map((text, i) => ({ text, bold: i % 2 === 1 }))
    .filter((run) => run.text !== "");
}
