"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import type { ChatMessage } from "./chat-types";
import { ArrowIcon, GenieTile, MicIcon } from "./icons";
import { clockTime } from "./read/format";
import type { ReplyProblem } from "./read/problem";
import { langOf, messageText } from "./read/text";
import { traceRows } from "./read/trace";
import { ReplyText } from "./ReplyText";
import type { StepTimes } from "./step-clock";
import { Trace } from "./Trace";
import { useDelay } from "./useDelay";
import { useFollowReply } from "./useFollowReply";
import styles from "./Conversation.module.css";

type Props = {
  /** Null while Genie has not started answering. */
  message: ChatMessage | null;
  /** The user message this answers: its time is the reply's time. */
  answers: ChatMessage | null;
  /** This is the newest reply: its trace is open. */
  newest: boolean;
  /** Genie is still writing this reply. */
  working: boolean;
  /** Set if this reply failed. */
  problem: ReplyProblem | null;
  onProblemButton: () => void;
  times: StepTimes;
  /** Picks, bill or tracker, shown here on phones. */
  results: ReactNode;
  /** "Picks on the board", on laptops, for a reply that put something on the board. */
  boardLink: { label: string; onClick: () => void } | null;
};

/** Thinking is shown only if nothing has arrived after this long (specs/chat.md 5). */
const THINKING_AFTER_MS = 1500;

export function GenieReply({ message, answers, newest, working, problem, onProblemButton, times, results, boardLink }: Props) {
  const ref = useRef<HTMLElement>(null);
  const text = message ? messageText(message) : "";
  const rows = message ? traceRows(message) : [];
  const thinking = useDelay(working && rows.length === 0 && text === "", THINKING_AFTER_MS);
  const at = answers?.metadata?.at;
  const started = message !== null;

  // While Genie writes, the reply's start moves to the top, so a long answer is read from there.
  useFollowReply(ref, working);

  // A reply to a spoken message gets focus when Genie finishes it (specs/chat.md 7).
  // Only at that moment: replies restored from an earlier visit never take focus. And not
  // from the text box: the user has left voice mode and may be typing.
  const spoken = answers?.metadata?.spoken === true;
  const wasWorking = useRef(false);
  useEffect(() => {
    const typing = document.activeElement?.matches("textarea, input") ?? false;
    // No scrolling: useFollowReply does that, unless the user has scrolled away.
    if (wasWorking.current && !working && spoken && started && !typing) ref.current?.focus({ preventScroll: true });
    wasWorking.current = working;
  }, [working, spoken, started]);

  return (
    <article ref={ref} className={styles.genie} aria-label="Genie replied" tabIndex={-1}>
      <div className={styles.who}>
        <GenieTile />
        <b>GENIE</b>
        {at && <time dateTime={at}>{clockTime(at)}</time>}
      </div>
      {(rows.length > 0 || thinking) && <Trace rows={rows} times={times} newest={newest} thinking={thinking} />}
      {text && <ReplyText text={text} lang={langOf(text)} className={styles.say} />}
      {problem && (
        <>
          <p className={`${styles.say} ${styles.error}`}>{problem.text}</p>
          {problem.instead && <p className={styles.say}>{problem.instead}</p>}
          {problem.button && (
            <Button variant="strong-outline" className={styles.retry} onClick={onProblemButton}>
              {problem.button === "retry" ? "Try again" : "New chat"}
            </Button>
          )}
        </>
      )}
      {results}
      {boardLink && (
        <button type="button" className={styles.toBoard} onClick={boardLink.onClick}>
          <span className={styles.toBoardLabel}>{boardLink.label}</span>
          <ArrowIcon />
        </button>
      )}
    </article>
  );
}

type GreetingProps = {
  firstName: string;
  /** The tracker of an order found on load (phones). */
  results: ReactNode;
  /** The chat is empty: on phones, say how to begin. */
  first: boolean;
  /** Without a mic, nothing mentions talking. */
  voice: boolean;
};

/** The greeting: Genie's first words, in English (lead decision for T15). */
export function Greeting({ firstName, results, first, voice }: GreetingProps) {
  return (
    <article className={styles.genie} aria-label="Genie">
      <div className={styles.who}>
        <GenieTile />
        <b>GENIE</b>
      </div>
      <p className={styles.say} lang="en">
        {firstName ? `Namaste ${firstName}.` : "Namaste."} What would you like to eat?
      </p>
      {results}
      {first && (
        <div className={styles.firstStep}>
          <p className={`${styles.firstTitle} cond`}>{voice ? "Tap the lime mic and talk" : "Tell Genie what you want"}</p>
          <p className={styles.firstHint}>
            {voice ? "Or type below. Try" : "For example"} <q lang="hi-Latn">kuch spicy veg khana, 300 ke andar</q>.
          </p>
        </div>
      )}
    </article>
  );
}

type BubbleProps = {
  message: { text: string; at?: string; spoken?: boolean };
  /** Set while the message waits for the connection. */
  onCancel?: () => void;
};

/** The user's message: a bubble, then the time, and "Spoken" if it came from the mic. */
export function UserBubble({ message, onCancel }: BubbleProps) {
  return (
    <article className={styles.user} aria-label={message.spoken ? "You said, by voice" : "You said"}>
      <p lang={langOf(message.text)}>{message.text}</p>
      <span className={styles.userMeta}>
        {message.spoken && (
          <>
            <MicIcon className={styles.micIcon} />
            Spoken ·{" "}
          </>
        )}
        {onCancel ? "Waiting to send" : message.at ? <time dateTime={message.at}>{clockTime(message.at)}</time> : null}
        {onCancel && (
          <Button variant="quiet" className={styles.cancel} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </span>
    </article>
  );
}
