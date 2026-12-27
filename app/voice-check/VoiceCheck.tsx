"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { StatusRegion, useStatus } from "@/components/account/StatusRegion";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { GenieCharacter } from "@/components/voice/GenieCharacter";
import { useSpeechSupport } from "@/components/voice/media";
import { POSES } from "@/components/voice/poses";
import type { VoiceLang } from "@/components/voice/voice-copy";
import { FakeMic, SCRIPTS, type Plan, type Script } from "./fake-recognizer";
import { loggedRecognizer } from "./logged-recognizer";
import { PretendChat } from "./PretendChat";
import { REPLIES, type Reply } from "./useFakeChat";
import styles from "./voice-check.module.css";

const SENTENCES = [
  "kuch spicy veg khana 300 ke andar peanut nahi",
  "haan",
  "yes 2424",
  "yes 999",
  "कुछ अच्छा सा भेज दो",
  "mujhe aaj raat ke khaane mein kuch halka chahiye jo jaldi aa jaye aur jisme dairy bilkul na ho kyunki mujhe allergy hai aur budget teen sau se kam rakhna please",
];

const toOptions = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

/** The voice mode with controls for what the microphone hears and how Genie answers. */
export function VoiceCheck() {
  const canListen = useSpeechSupport();
  const [source, setSource] = useState<"scripted" | "real">("scripted");
  const [plan, setPlan] = useState<Plan>({ script: "words", sentence: SENTENCES[0] });
  const [reply, setReply] = useState<Reply>("answer");
  const [lang, setLang] = useState<VoiceLang>("en-IN");

  const [fakeMic] = useState(() => new FakeMic(plan));
  useEffect(() => fakeMic.use(plan), [fakeMic, plan]);

  // ---- The log: what the browser sent and what the screen reader hears ----
  const [lines, setLines] = useState<string[]>([]);
  const lastLine = useRef(0);
  const log = useCallback((line: string) => {
    const now = Date.now();
    const gap = lastLine.current === 0 ? 0 : now - lastLine.current;
    lastLine.current = now;
    setLines((old) => [...old.slice(-79), `+${gap} ms  ${line}`]);
  }, []);
  const { status, announce } = useStatus();
  const say = useCallback(
    (text: string) => {
      announce(text);
      log(`says “${text}”`);
    },
    [announce, log],
  );

  const realMic = useCallback(() => loggedRecognizer(log), [log]);
  const createRecognizer = source === "scripted" ? fakeMic.recognizer : canListen ? realMic : undefined;

  return (
    <div className={styles.page}>
      <aside className={styles.panel} aria-label="Controls">
        <p className="eyebrow">Voice check · development only</p>
        <Select
          label="Microphone"
          required
          value={source}
          onChange={(e) => setSource(e.target.value as typeof source)}
          options={[
            { value: "scripted", label: "Scripted" },
            { value: "real", label: canListen ? "Real" : "Real (this browser cannot listen)" },
          ]}
        />
        {source === "scripted" && (
          <>
            <Select
              label="What the browser does"
              required
              value={plan.script}
              onChange={(e) => setPlan({ ...plan, script: e.target.value as Script })}
              options={toOptions(SCRIPTS)}
            />
            <Select
              label="What it hears"
              required
              value={plan.sentence}
              onChange={(e) => setPlan({ ...plan, sentence: e.target.value })}
              options={SENTENCES.map((sentence) => ({ value: sentence, label: sentence }))}
            />
          </>
        )}
        <Select label="Genie’s reply" required value={reply} onChange={(e) => setReply(e.target.value as Reply)} options={toOptions(REPLIES)} />

        <details className={styles.details}>
          <summary>Log</summary>
          <pre className={styles.log}>{lines.join("\n") || "Nothing yet."}</pre>
          <Button variant="secondary" size="sm" onClick={() => navigator.clipboard?.writeText(`${navigator.userAgent}\n${lines.join("\n")}`)}>
            Copy the log
          </Button>
        </details>
        <details className={styles.details}>
          <summary>Every pose</summary>
          <ul className={styles.poses}>
            {POSES.map((pose) => (
              <li key={pose}>
                <div className={styles.pose}>
                  <GenieCharacter pose={pose} />
                </div>
                {pose}
              </li>
            ))}
          </ul>
        </details>
      </aside>

      {/* A new key starts again with an unused recognizer from the other microphone. */}
      <PretendChat key={source} reply={reply} lang={lang} onLang={setLang} announce={say} createRecognizer={createRecognizer} />
      <StatusRegion status={status} />
    </div>
  );
}
