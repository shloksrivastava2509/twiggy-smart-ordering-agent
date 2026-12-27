import type { RecognitionLike, ResultListLike } from "@/components/voice/listener";
import { createRecognition } from "@/components/voice/speech";

const EVENTS = ["start", "audiostart", "soundstart", "speechstart", "result", "nomatch", "speechend", "soundend", "audioend", "error", "end"];

/** The browser's own recognizer, with every event it sends written to the log. */
export function loggedRecognizer(log: (line: string) => void): RecognitionLike | null {
  const recognizer = createRecognition();
  if (!recognizer) return null;
  const target = recognizer as unknown as EventTarget;
  for (const name of EVENTS) {
    target.addEventListener(name, (event) => log(`mic ${name}${details(event)}`));
  }
  return recognizer;
}

/** The error code, or the words in a result: ` “haan” final`. */
function details(event: Event): string {
  if ("error" in event) return `: ${event.error}`;
  if (!("results" in event)) return "";
  const results = Array.from(event.results as ResultListLike);
  return results.map((result) => ` “${result[0]?.transcript}”${result.isFinal ? " final" : ""}`).join(" +");
}
