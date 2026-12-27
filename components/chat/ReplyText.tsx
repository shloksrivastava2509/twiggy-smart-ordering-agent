import { paragraphs } from "./read/text";

/**
 * Genie's words as paragraphs, with **bold** kept. The text is never treated as HTML:
 * each run becomes a text node, so nothing the model writes can inject markup.
 */
export function ReplyText({ text, lang, className }: { text: string; lang: string; className: string }) {
  return paragraphs(text).map((lines, p) => (
    <p key={p} className={className} lang={lang}>
      {lines.map((runs, l) => (
        <span key={l}>
          {l > 0 && <br />}
          {runs.map((run, r) => (run.bold ? <b key={r}>{run.text}</b> : <span key={r}>{run.text}</span>))}
        </span>
      ))}
    </p>
  ));
}
