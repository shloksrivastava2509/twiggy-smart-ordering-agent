"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { ChatMessage, WaitingMessage } from "./chat-types";
import { GenieReply, Greeting, UserBubble } from "./GenieReply";
import type { ReplyProblem } from "./read/problem";
import { conversationRows, GREETING_ID } from "./read/results";
import { messageText } from "./read/text";
import type { StepTimes } from "./step-clock";
import { pageScrolls } from "./useFollowReply";
import styles from "./Conversation.module.css";

type Props = {
  messages: ChatMessage[];
  /** Genie is writing a reply. */
  busy: boolean;
  /** The last turn failed. */
  problem: ReplyProblem | null;
  onRetry: () => void;
  onNewChat: () => void;
  waiting: WaitingMessage | null;
  /** Takes the waiting message back into the text box. */
  onCancelWaiting: () => void;
  firstName: string;
  /** The mic can be used here. */
  voice: boolean;
  /** The last voice turn began with a tap, not a key: the reply takes focus without a ring. */
  tapped: boolean;
  times: StepTimes;
  /** The picks, bill or tracker a reply shows inline (phones). */
  resultsFor: (replyId: string, message: ChatMessage | null) => ReactNode;
  /** The "on the board" link for a reply (laptops), or null. */
  boardLinkFor: (message: ChatMessage) => { label: string; onClick: () => void } | null;
};

/** The conversation: Genie's greeting, then each message and Genie's reply to it. */
export function Conversation({ messages, busy, problem, onRetry, onNewChat, waiting, onCancelWaiting, firstName, voice, tapped, times, resultsFor, boardLinkFor }: Props) {
  const logRef = useRef<HTMLDivElement>(null);
  const rows = conversationRows(messages, busy || problem !== null);
  const lastUserId = messages.findLast((m) => m.role === "user")?.id;
  const lastRowKey = rows.at(-1)?.key;

  // A new message from the user (or a restored chat): show the end of the conversation.
  useEffect(() => {
    if (!lastUserId && !waiting) return;
    if (pageScrolls()) window.scrollTo({ top: document.documentElement.scrollHeight });
    else if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [lastUserId, waiting]);

  return (
    <div ref={logRef} className={styles.log} role="log" aria-label="Conversation with Genie" data-tapped={tapped || undefined}>
      <Greeting firstName={firstName} results={resultsFor(GREETING_ID, null)} first={rows.length === 0 && !waiting} voice={voice} />
      {rows.map((row) => {
        if (row.kind === "user") {
          const meta = (row.message as ChatMessage).metadata;
          return <UserBubble key={row.key} message={{ text: messageText(row.message), at: meta?.at, spoken: meta?.spoken }} />;
        }
        const message = row.message as ChatMessage | null;
        const last = row.key === lastRowKey;
        return (
          <GenieReply
            key={row.key}
            message={message}
            answers={row.answers as ChatMessage | null}
            newest={last}
            working={last && busy}
            problem={last ? problem : null}
            onProblemButton={problem?.button === "retry" ? onRetry : onNewChat}
            times={times}
            results={message ? resultsFor(message.id, message) : null}
            boardLink={message && !(last && busy) ? boardLinkFor(message) : null}
          />
        );
      })}
      {waiting && <UserBubble message={waiting} onCancel={onCancelWaiting} />}
    </div>
  );
}
