"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";
import { focusAtEnd } from "@/components/voice/focus-at-end";
import { GenieStage } from "@/components/voice/GenieStage";
import { BILL_TOTAL } from "@/components/voice/HoldStrip";
import { LangButton } from "@/components/voice/LangButton";
import type { RecognitionLike } from "@/components/voice/listener";
import { MicButton } from "@/components/voice/MicButton";
import { useGenieVoice } from "@/components/voice/useGenieVoice";
import { rupees, type VoiceLang } from "@/components/voice/voice-copy";
import { previewPending } from "@/components/voice/voice-text";
import { BUDGET_INR, useFakeChat, type Reply } from "./useFakeChat";
import styles from "./voice-check.module.css";

type Props = {
  reply: Reply;
  lang: VoiceLang;
  onLang: (lang: VoiceLang) => void;
  announce: (text: string) => void;
  createRecognizer: (() => RecognitionLike | null) | undefined;
};

/** A small chat column with the voice mode plugged in as docs/build-notes.md (T18b) describes. */
export function PretendChat({ reply, lang, onLang, announce, createRecognizer }: Props) {
  const { messages, status, sendMessage, regenerate, yesCanPlace } = useFakeChat(reply);
  const [text, setText] = useState("");
  const [added, setAdded] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const busy = status === "submitted" || status === "streaming";

  const voice = useGenieVoice({
    status,
    messages,
    sendMessage,
    regenerate,
    setComposerText: setText,
    focusComposer: () => focusAtEnd(field.current),
    lang,
    announce,
    yesCanPlace,
    createRecognizer,
  });

  function send(event: FormEvent) {
    event.preventDefault();
    if (busy || text.trim() === "") return;
    sendMessage({ text: text.trim() });
    setText("");
  }

  const bill = previewPending(messages);
  return (
    <main className={styles.chat}>
      <div className={styles.messages}>
        <h1 className={styles.title}>Voice check</h1>
        <p>
          This is plain text: a tap here, or on empty space, goes back to typing. Scrolling, dragging and selecting it do not. The{" "}
          <a href="#link">link</a> and the button keep their own jobs.
        </p>
        <Button variant="secondary" size="sm" onClick={() => setAdded(added + 1)}>
          Add to tray ({added})
        </Button>
        {messages.map(({ id, role, parts }) => (
          <p key={id} className={role === "user" ? styles.user : styles.genie}>
            {parts.map((part) => (part.type === "text" ? part.text : "")).join("")}
          </p>
        ))}
        {bill && (
          <Card className={styles.bill}>
            <p className="eyebrow">Total</p>
            <p className={`${styles.total} cond`} {...BILL_TOTAL}>
              {rupees(bill.total)}
            </p>
            <Button size="lg" disabled={busy} onClick={() => sendMessage({ text: bill.total > BUDGET_INR ? `yes, ${bill.total}` : "yes" })}>
              Yes, place order
            </Button>
          </Card>
        )}
      </div>

      <div className={styles.dock}>
        {voice.dockMode === "voice" ? (
          <GenieStage voice={voice} />
        ) : (
          <>
            <form className={styles.composer} onSubmit={send} autoComplete="off">
              <LangButton voice={voice} lang={lang} onChange={onLang} />
              <input
                ref={field}
                className={styles.field}
                aria-label="Message Genie"
                aria-describedby="voice-note"
                placeholder="Ask Genie…"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <MicButton voice={voice} describedBy="voice-note" />
            </form>
            <div id="voice-note">{voice.textNotice && <Notice kind={voice.textNotice.kind}>{voice.textNotice.text}</Notice>}</div>
          </>
        )}
      </div>
    </main>
  );
}
