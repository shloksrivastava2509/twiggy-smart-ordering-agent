"use client";

import { useEffect, useRef, useState } from "react";
import { GenieStage } from "@/components/voice/GenieStage";
import type { AddToCartInput, Cart, Order } from "@/lib/client/api";
import { Board } from "./Board";
import type { ChatMessage, ChatProfile, SendText, WaitingMessage } from "./chat-types";
import { Composer, COMPOSER_FIELD_ID } from "./Composer";
import { Conversation } from "./Conversation";
import { Dock } from "./Dock";
import { Header } from "./Header";
import type { Bill } from "./read/bill";
import { trayState } from "./read/cart";
import { clockTime, firstName } from "./read/format";
import { picksIn } from "./read/picks";
import type { ReplyProblem } from "./read/problem";
import { boardReplyId, GREETING_ID, hasResults, replyResults } from "./read/results";
import { Results, type ResultsShared } from "./Results";
import type { StepTimes } from "./step-clock";
import { TrayBar, TrayFold, TraySheet } from "./Tray";
import { newestHeading } from "./useFocusAfterLoss";
import type { ChatVoice } from "./useChatVoice";
import styles from "./ChatScreen.module.css";

/** Sent by "Get the bill" in the tray panel. */
const GET_BILL = "Show me the bill";

/** What the screen can ask for: ChatScreen does it on the server, the fixture page (/ui/chat) pretends. */
export type ChatActions = {
  send: SendText;
  /** The bill's Yes: sends "yes, {total}" and shows "Placing order…". */
  onYes: SendText;
  /** Takes back the message that waits for the connection: its words return to the text box. */
  cancelWaiting: () => void;
  /** Sends the failed turn again. */
  retry: () => void;
  /** Clears the chat on this device, after asking if the bill or a finished order would go. */
  newChat: () => void;
  /** Changes the tray. Rejects with the ApiError if the server refused. */
  changeCart: (input: AddToCartInput) => Promise<void>;
  refreshOrder: () => void;
  cancelOrder: (orderId: string) => Promise<unknown>;
};

type Props = {
  profile: ChatProfile;
  messages: ChatMessage[];
  /** Genie is answering. */
  busy: boolean;
  /** The Yes was pressed or said, and Genie is answering it. */
  placing: boolean;
  /** The last turn failed. */
  problem: ReplyProblem | null;
  waiting: WaitingMessage | null;
  times: StepTimes;
  online: boolean;
  cart: Cart | null;
  /** The newest bill (useBill), or null. */
  bill: Bill | null;
  order: Order | null;
  /** The reply that shows the tracker (GREETING_ID for an order found on load), or null. */
  orderReplyId: string | null;
  /** The composer's text and Genie's voice mode. Without a mic, no words on the screen mention talking. */
  chatVoice: ChatVoice;
  actions: ChatActions;
};

/** The time of the user message a reply answers, as "12:40 pm". */
function replyTime(messages: ChatMessage[], replyId: string): string | null {
  const index = messages.findIndex((m) => m.id === replyId);
  const asked = messages.slice(0, index).findLast((m) => m.role === "user");
  return asked?.metadata?.at ? clockTime(asked.metadata.at) : null;
}

/**
 * The chat screen as the user sees it (specs/chat.md): header, conversation and dock,
 * the board, and the tray. Everything from the network comes in as props.
 */
export function ChatView(props: Props) {
  const { profile, messages, busy, cart, bill, order, actions } = props;
  const { voice, text, setText, lang, setLang } = props.chatVoice;
  const waiting = props.waiting !== null;
  // One message at a time: while Genie answers one, or one waits, no button sends another.
  const cannotSend = busy || waiting;
  const { genieRef } = voice;
  // Until the order's first status arrives there is no tracker, so the board keeps the bill.
  const orderReplyId = order ? props.orderReplyId : null;

  // ---- The tray ----
  const hasItems = (cart?.items.length ?? 0) > 0;
  const tray = trayState(bill);
  const [sheetOpen, setSheetOpen] = useState(false);

  // After a dish's last portion is removed, its row and the pressed button are gone:
  // focus goes to that tray's heading, or to the dock once the tray is empty: the text box,
  // or the genie who stands in its place in voice mode.
  const [removed, setRemoved] = useState<{ dishId: string; heading: string } | null>(null);
  const handled = useRef<typeof removed>(null);
  useEffect(() => {
    if (!removed || handled.current === removed) return;
    if (cart?.items.some((item) => item.dish_id === removed.dishId)) return; // the tray shown is not new yet
    handled.current = removed;
    const focusLost = document.activeElement === null || document.activeElement === document.body;
    if (!focusLost) return;
    if (hasItems) document.getElementById(removed.heading)?.focus();
    else (genieRef.current ?? document.getElementById(COMPOSER_FIELD_ID))?.focus();
  }, [removed, cart, hasItems, genieRef]);
  const onRemoved = (dishId: string, heading: string) => setRemoved({ dishId, heading });

  // ---- The board ----
  const newestOnBoard = boardReplyId(messages, bill, orderReplyId) ?? (orderReplyId === GREETING_ID ? GREETING_ID : null);
  // An older reply's "on the board" link pins it there until a newer reply has results.
  const [pin, setPin] = useState<{ id: string; over: string | null } | null>(null);
  const onBoard = pin && pin.over === newestOnBoard ? pin.id : newestOnBoard;
  const boardRef = useRef<HTMLElement>(null);
  useEffect(() => {
    boardRef.current?.scrollTo({ top: 0 });
  }, [newestOnBoard]);

  function showOnBoard(replyId: string) {
    setPin({ id: replyId, over: newestOnBoard });
    requestAnimationFrame(() => boardRef.current && newestHeading(boardRef.current)?.focus());
  }

  const shared: ResultsShared = {
    bill,
    order,
    cart,
    busy: cannotSend,
    placing: props.placing,
    send: actions.send,
    onYes: actions.onYes,
    changeCart: actions.changeCart,
    refreshOrder: actions.refreshOrder,
    cancelOrder: actions.cancelOrder,
    voice: voice.available,
  };

  function resultsFor(replyId: string, message: ChatMessage | null, place: "board" | "inline") {
    return (
      <Results
        shared={shared}
        place={place}
        picks={message ? picksIn(message) : null}
        showBill={bill?.replyId === replyId}
        showOrder={orderReplyId === replyId}
        time={message ? replyTime(messages, replyId) : null}
      />
    );
  }

  function boardLinkFor(message: ChatMessage) {
    const results = replyResults(message, bill, orderReplyId);
    if (!hasResults(results)) return null;
    const what = results.order ? "Order" : results.bill ? "Bill" : "Picks";
    return { label: `${what} on the board`, onClick: () => showOnBoard(message.id) };
  }

  const boardMessage = messages.find((m) => m.id === onBoard) ?? null;
  return (
    <>
      <Header profile={profile} busy={busy} onNewChat={actions.newChat} />
      <div className={styles.split}>
        <main className={styles.chat}>
          <h1 className="sr-only">Chat with Genie</h1>
          <Conversation
            messages={messages}
            busy={busy}
            // When the genie offers Try again in the dock, the chat shows only the words.
            problem={props.problem && voice.words.retry ? { ...props.problem, button: null } : props.problem}
            onRetry={actions.retry}
            onNewChat={actions.newChat}
            waiting={props.waiting}
            onCancelWaiting={actions.cancelWaiting}
            firstName={firstName(profile.name)}
            voice={voice.available}
            tapped={voice.tapped}
            times={props.times}
            resultsFor={(replyId, message) => resultsFor(replyId, message, "inline")}
            boardLinkFor={boardLinkFor}
          />
          <Dock
            mode={voice.dockMode}
            holding={voice.hold !== null}
            tray={
              hasItems && cart && !voice.hideTray && <TrayFold cart={cart} state={tray} onOpen={() => setSheetOpen(true)} genieRef={genieRef} />
            }
            composer={
              <Composer
                text={text}
                setText={setText}
                lang={lang}
                setLang={setLang}
                voice={voice}
                onSend={(words) => actions.send(words)}
                busy={busy}
                online={props.online}
                waiting={waiting}
              />
            }
            voiceStage={<GenieStage voice={voice} />}
          />
        </main>
        <Board
          ref={boardRef}
          results={onBoard ? resultsFor(onBoard, boardMessage, "board") : null}
          voice={voice.available}
          tray={
            hasItems &&
            cart && (
              <TrayBar
                cart={cart}
                state={tray}
                changeCart={actions.changeCart}
                onRemoved={onRemoved}
                onOpen={() => setSheetOpen(true)}
              />
            )
          }
        />
      </div>
      {cart && (
        <TraySheet
          cart={cart}
          state={tray}
          open={sheetOpen && hasItems}
          busy={cannotSend}
          onClose={() => setSheetOpen(false)}
          changeCart={actions.changeCart}
          onRemoved={onRemoved}
          onGetBill={() => actions.send(GET_BILL)}
        />
      )}
    </>
  );
}
