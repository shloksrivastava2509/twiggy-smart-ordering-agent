"use client";

import type { FormEvent, KeyboardEvent } from "react";
import { Notice } from "@/components/ui/Notice";
import { LangButton } from "@/components/voice/LangButton";
import { MicButton } from "@/components/voice/MicButton";
import type { GenieVoice } from "@/components/voice/useGenieVoice";
import { OFFLINE, type VoiceLang } from "@/components/voice/voice-copy";
import { ArrowIcon } from "./icons";
import styles from "./Dock.module.css";

/** The text box's id: focus goes here when voice mode ends, or when the tray it was in is gone. */
export const COMPOSER_FIELD_ID = "chat-field";
const NOTE_ID = "chat-note";

/** One message already waits for the connection. */
const ONE_WAITS = "You’re offline. The message above will send when you’re back. To send another, cancel it first.";

/** The server's limit for one message (app/api/chat/route.ts). */
const MAX_CHARS = 2000;

type Props = {
  /** Held by the screen, because voice mode takes the composer away and can add words to it. */
  text: string;
  setText: (text: string) => void;
  lang: VoiceLang;
  setLang: (lang: VoiceLang) => void;
  voice: GenieVoice;
  onSend: (text: string) => void;
  /** Genie is answering: the message can be written but not sent yet. */
  busy: boolean;
  online: boolean;
  /** A message waits for the connection: this one can be written but not sent. */
  waiting: boolean;
};

/**
 * The text box and Send, with the language and the mic beside them when the browser can
 * listen. Enter sends; Shift+Enter makes a new line (specs/chat.md 7).
 */
export function Composer({ text, setText, lang, setLang, voice, onSend, busy, online, waiting }: Props) {
  const empty = text.trim() === "";
  const blocked = empty || busy || waiting;

  function send(event?: FormEvent) {
    event?.preventDefault();
    if (blocked) return;
    onSend(text.trim());
    setText("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // isComposing: Enter that confirms a word in an input method (Hindi, for example) does not send.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) send(event);
  }

  const ownNote = busy ? "Genie is still answering." : waiting ? ONE_WAITS : online ? null : OFFLINE;
  // The mic's note says why it is closed or did not work, so it goes first.
  const note = voice.textNotice?.text ?? ownNote;
  const noteId = note ? NOTE_ID : undefined;
  return (
    <>
      <form className={`${styles.composer} ${voice.available ? styles.withMic : ""}`} onSubmit={send} autoComplete="off">
        {voice.available && (
          <div className={styles.lang}>
            <LangButton voice={voice} lang={lang} onChange={setLang} />
          </div>
        )}
        <label className="sr-only" htmlFor={COMPOSER_FIELD_ID}>
          Message Genie
        </label>
        <textarea
          id={COMPOSER_FIELD_ID}
          className={styles.field}
          rows={1}
          maxLength={MAX_CHARS}
          placeholder="Ask Genie…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          aria-describedby={noteId}
        />
        {/* aria-disabled, not disabled: focus stays on Send after sending. */}
        <button type="submit" className={styles.send} aria-label="Send" aria-disabled={blocked || undefined}>
          <ArrowIcon />
        </button>
        <MicButton voice={voice} describedBy={noteId} />
      </form>
      {note && (
        <div id={NOTE_ID}>
          <Notice kind={voice.textNotice?.kind}>{note}</Notice>
        </div>
      )}
    </>
  );
}
