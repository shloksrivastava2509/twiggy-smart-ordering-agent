// The browser's speech recognition and speech output, behind a few plain functions
// (docs/design/genie-voice-plan.md 4.1). Nothing here runs on import, so the server
// and the tests can load the file.

import { messageLanguage } from "@/lib/genie/language";
import type { RecognitionLike } from "./listener";

type RecognitionConstructor = new () => RecognitionLike;

/** The browser's speech recognition, or null (Firefox). iPhones only have the webkit name. */
export function getRecognitionCtor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const speechWindow = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null;
}

/** A new recognizer, or null if the browser has none. The listener sets its language. */
export function createRecognition(): RecognitionLike | null {
  const Recognition = getRecognitionCtor();
  return Recognition ? new Recognition() : null;
}

// ---- Speech output ----

function synth(): SpeechSynthesis | null {
  return typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
}

/** Words in the names of the natural voices: Apple's downloads, Edge's and Chrome's online ones. */
const NATURAL = /premium|enhanced|natural|neural|siri|google/i;
/** Apple's oldest-sounding voices, which come with every iPhone and Mac. Used only if there is nothing else. */
const ROBOTIC = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|eddy|flo|fred|good news|grandma|grandpa|jester|junior|kathy|organ|ralph|reed|rocko|sandy|shelley|superstar|trinoids|whisper|wobble|zarvox)\b/i;

type VoiceLike = { lang: string; name: string; voiceURI: string };

/** Voice lists name languages "hi-IN" or "hi_IN". */
const langOf = (voice: { lang: string }) => voice.lang.replace("_", "-").toLowerCase();

function quality({ name, voiceURI }: VoiceLike): number {
  if (NATURAL.test(`${name} ${voiceURI}`)) return 2;
  return ROBOTIC.test(name) ? 0 : 1;
}

/**
 * The best voice for this reply, or null (the browser then picks one for the language).
 * An English reply gets an English voice: a Hindi one reads it in a flat, broken way.
 * Hindi and Hinglish get a Hindi voice, else an Indian English one. The most natural
 * voice wins, then the nearest accent.
 */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], text: string): V | null {
  const accents = isEnglish(text) ? ["en-in", "en-gb", "en-us"] : ["hi-in", "en-in"];
  const rank = (voice: V) => quality(voice) * 10 - accents.indexOf(langOf(voice));
  const usable = voices.filter((voice) => accents.includes(langOf(voice)));
  return usable.reduce<V | null>((best, voice) => (best === null || rank(voice) > rank(best) ? voice : best), null);
}

/** Text that shows no language ("Done.") is read as English, Genie's default. */
function isEnglish(text: string): boolean {
  return (messageLanguage(text) ?? "English") === "English";
}

/** The utterance being read. Kept here because a browser can drop one that nothing refers to. */
let current: SpeechSynthesisUtterance | null = null;

/**
 * Read a reply aloud. `onDone` runs once when it ends or fails, but not after
 * cancelSpeech() (whoever cancels has already moved on). Returns false, and never calls
 * onDone, if the browser will not speak.
 */
export function speak(text: string, onDone: () => void): boolean {
  const speech = synth();
  if (!speech) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  // Voices can load after the page; with none yet, the browser picks one for the language.
  const voice = pickVoice(speech.getVoices(), text);
  utterance.lang = voice?.lang.replace("_", "-") ?? (isEnglish(text) ? "en-IN" : "hi-IN");
  if (voice) utterance.voice = voice;
  const done = () => {
    if (current !== utterance) return; // cancelled by us
    current = null;
    onDone();
  };
  utterance.onend = done;
  utterance.onerror = done;
  current = utterance;
  if (accepted(speech, utterance)) return true;
  current = null;
  return false;
}

/**
 * An iPhone refuses speech that was never first started in a tap, and says nothing about
 * it: no error, no event. The only sign is that nothing is speaking or waiting afterwards.
 */
function accepted(speech: SpeechSynthesis, utterance: SpeechSynthesisUtterance): boolean {
  speech.speak(utterance);
  return speech.speaking || speech.pending;
}

/** Stop reading. Speech output is left alone when it is quiet: starting it can disturb an iPhone's mic. */
export function cancelSpeech(): void {
  const speech = synth();
  current = null;
  if (speech && (speech.speaking || speech.pending)) speech.cancel();
}

/**
 * Call from a tap: starts a silent, empty utterance, after which an iPhone lets replies
 * be read aloud. Returns true once the browser has allowed it.
 */
export function unlockSpeech(): boolean {
  const speech = synth();
  if (!speech) return false;
  const silent = new SpeechSynthesisUtterance("");
  silent.volume = 0;
  return accepted(speech, silent);
}
