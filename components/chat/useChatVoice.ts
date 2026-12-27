import type { ChatStatus } from "ai";
import { useEffect, useRef, useState } from "react";
import { focusAtEnd } from "@/components/voice/focus-at-end";
import type { RecognitionLike } from "@/components/voice/listener";
import { useGenieVoice, type GenieVoice } from "@/components/voice/useGenieVoice";
import { fillComposer, OFFLINE, type VoiceLang } from "@/components/voice/voice-copy";
import type { Announcer } from "./announcer";
import type { ChatMessage, SendText } from "./chat-types";
import { COMPOSER_FIELD_ID } from "./Composer";
import { isYesTo, yesCanPlace, type Bill } from "./read/bill";
import type { ReplyProblem } from "./read/problem";

type Input = {
  status: ChatStatus;
  messages: ChatMessage[];
  /** The bill on screen. */
  bill: Bill | null;
  send: SendText;
  /** What the bill's Yes does: sends the words and shows "Placing order…". */
  onYes: SendText;
  problem: ReplyProblem | null;
  /** Try again: sends the failed turn once more. */
  retry: () => void;
  /** A message waits for the connection. */
  waiting: boolean;
  announcer: Announcer;
  /** Only the fixture page (/ui/chat) passes one: a scripted microphone. */
  createRecognizer?: () => RecognitionLike | null;
};

export type ChatVoice = {
  /** The composer's text. It lives here because the composer is away in voice mode, and words heard but not sent go into it. */
  text: string;
  setText: (text: string) => void;
  /** The language the mic listens in. */
  lang: VoiceLang;
  setLang: (lang: VoiceLang) => void;
  /** Puts words that Genie did not get back in the text box, and goes to it, out of voice mode. */
  backToBox: (words: string) => void;
  voice: GenieVoice;
};

const focusComposer = () => focusAtEnd(document.getElementById(COMPOSER_FIELD_ID) as HTMLTextAreaElement | null);

/** Joins Genie's voice mode to the chat (docs/build-notes.md, T18c). */
export function useChatVoice({ status, messages, bill, send, onYes, problem, retry, waiting, announcer, createRecognizer }: Input): ChatVoice {
  const [text, setText] = useState("");
  const [lang, setLang] = useState<VoiceLang>("en-IN");

  // These two must stay above useGenieVoice: its own line, if it has one, comes after theirs
  // and replaces it, so each event is announced once.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && status === "ready") announcer.say("Genie replied.");
    wasBusy.current = status === "submitted" || status === "streaming";
  }, [status, announcer]);
  useEffect(() => {
    if (waiting) announcer.say(OFFLINE);
  }, [waiting, announcer]);

  const voice = useGenieVoice({
    status,
    messages,
    // A spoken yes to the bill does what its Yes button does.
    sendMessage: ({ text: words }) => (bill && isYesTo(bill, words) ? onYes(words, true) : send(words, true)),
    regenerate: retry,
    setComposerText: setText,
    focusComposer,
    lang,
    announce: (line) => announcer.say(line),
    errorText: problem?.text ?? null,
    canRetry: problem?.button === "retry",
    yesCanPlace: bill !== null && yesCanPlace(bill),
    waiting,
    createRecognizer,
  });

  function backToBox(words: string) {
    if (words) setText((current) => fillComposer(current, words, "words"));
    voice.pressBand(); // out of voice mode; the box gets the focus once it is back
    focusComposer(); // already there, if the genie was not
  }

  return { text, setText, lang, setLang, backToBox, voice };
}
