"use client";

import Link from "next/link";
import { SCRIPTS, type Plan, type Script } from "@/app/voice-check/fake-recognizer";
import { CHAT_STORAGE_KEY } from "@/components/chat/saved-chat";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import styles from "./ChatCheck.module.css";
import { MIC_CHOICES, type ChatState, type MicChoice } from "./states";

/** What the scripted microphone can hear. The amounts are the totals of the made-up bills. */
const SENTENCES = [
  "kuch spicy veg khana 300 ke andar peanut nahi",
  "haan",
  "Show me the bill",
  "yes 234",
  "yes 2424",
  "yes 999",
  "कुछ अच्छा सा भेज दो",
];
export const FIRST_PLAN: Plan = { script: "words", sentence: SENTENCES[0] };

type Props = {
  state: ChatState;
  mic: MicChoice;
  plan: Plan;
  onPlan: (plan: Plan) => void;
  failNext: boolean;
  onFailNext: (fail: boolean) => void;
  offline: boolean;
  onOffline: (offline: boolean) => void;
  busy: boolean;
  onLongReply: () => void;
};

/** "Check", at the top right: what to look at, what the microphone hears and how Genie answers. */
export function CheckPanel({ state, mic, plan, onPlan, failNext, onFailNext, offline, onOffline, busy, onLongReply }: Props) {
  function startAgain() {
    sessionStorage.removeItem(CHAT_STORAGE_KEY);
    location.reload();
  }

  return (
    <details className={styles.panel}>
      <summary>Check</summary>
      <div className={styles.controls}>
        <p>
          <b>{state.title}.</b> {state.look}
        </p>
        <p>
          Microphone:{" "}
          {Object.entries(MIC_CHOICES).map(([choice, label]) => (
            // A link, so the page starts again with the other microphone.
            <a key={choice} className={styles.choice} href={`/ui/chat?state=${state.id}&mic=${choice}`} aria-current={choice === mic || undefined}>
              {label}
            </a>
          ))}
        </p>
        {mic === "scripted" && (
          <>
            <Select
              label="It hears"
              required
              value={plan.sentence}
              onChange={(e) => onPlan({ ...plan, sentence: e.target.value })}
              options={SENTENCES.map((sentence) => ({ value: sentence, label: sentence }))}
            />
            <Select
              label="What the browser does"
              required
              value={plan.script}
              onChange={(e) => onPlan({ ...plan, script: e.target.value as Script })}
              options={Object.entries(SCRIPTS).map(([value, label]) => ({ value, label }))}
            />
          </>
        )}
        <label className={styles.fail}>
          <input type="checkbox" checked={failNext} onChange={(e) => onFailNext(e.target.checked)} />
          The next reply fails
        </label>
        <label className={styles.fail}>
          <input type="checkbox" checked={offline} onChange={(e) => onOffline(e.target.checked)} />
          The browser is offline
        </label>
        <Button variant="secondary" size="sm" disabled={busy} onClick={onLongReply}>
          Stream a long reply
        </Button>
        <Button variant="secondary" size="sm" onClick={startAgain}>
          Start again
        </Button>
        <Link href="/ui/chat">All states</Link>
      </div>
    </details>
  );
}
