"use client";

import { useChat } from "@ai-sdk/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { leaveForLogin, onLogoutElsewhere } from "@/components/account/logout";
import { cancelOrder, type AddToCartInput } from "@/lib/client/api";
import { Announcer, StatusRegion } from "./announcer";
import type { ChatMessage, ChatProfile, SendText } from "./chat-types";
import { ChatView, type ChatActions } from "./ChatView";
import { noteTrayChange } from "./read/bill";
import { newChatQuestion, unansweredWords } from "./read/new-chat";
import { isFinal, orderInMessages, STATUS_WORD } from "./read/order";
import { chatProblem, replyProblem } from "./read/problem";
import { GREETING_ID } from "./read/results";
import type { SavedChat } from "./saved-chat";
import { serverSnapshot, StepClock, TimedTransport } from "./step-clock";
import { useBill } from "./useBill";
import { useCart } from "./useCart";
import { useChatVoice } from "./useChatVoice";
import { useOnline } from "./useOnline";
import { useOrderTracking } from "./useOrderTracking";
import { useRunningOrder } from "./useRunningOrder";
import { useSavedChat } from "./useSavedChat";
import { useWaitingMessage } from "./useWaitingMessage";

/**
 * The chat screen (specs/chat.md): the chat with Genie, the tray and the order, kept in
 * step with the server. ChatView draws it.
 */
export function ChatScreen({ profile }: { profile: ChatProfile }) {
  const router = useRouter();
  const goToLogin = useCallback(() => router.replace("/login?next=/chat"), [router]);
  useEffect(() => onLogoutElsewhere(leaveForLogin), []);

  const [announcer] = useState(() => new Announcer());
  const [clock] = useState(() => new StepClock());
  const [transport] = useState(() => new TimedTransport(clock));
  const times = useSyncExternalStore(clock.subscribe, clock.snapshot, serverSnapshot);

  const cart = useCart(goToLogin);
  const [placing, setPlacing] = useState(false);
  const { messages, setMessages, sendMessage, regenerate, status, error, clearError } = useChat<ChatMessage>({
    transport,
    throttle: 50,
    onFinish: () => {
      // Genie may have changed the tray, even in a turn that failed later.
      cart.reload();
      setPlacing(false);
    },
  });
  const busy = status === "submitted" || status === "streaming";

  // Each tray change cancels the bill before it for good (read/bill.ts).
  const [trayChanges, setTrayChanges] = useState<readonly string[]>([]);
  const onTrayChanged = () => setTrayChanges((changes) => noteTrayChange(changes, messages, busy));
  const restore = useCallback(
    (saved: SavedChat) => {
      setMessages(saved.messages as ChatMessage[]);
      setTrayChanges(saved.trayChanges);
    },
    [setMessages],
  );
  useSavedChat(profile.id, messages, trayChanges, restore, busy);
  const bill = useBill({ messages, busy, cart: cart.cart, cartCurrent: cart.current, trayChanges, onTrayChanged });

  // ---- Sending, offline and failures ----
  const online = useOnline();
  const sendNow: SendText = useCallback(
    (text, spoken = false) => void sendMessage({ text, metadata: { at: new Date().toISOString(), spoken } }),
    [sendMessage],
  );
  const { waiting, send, cancelWaiting } = useWaitingMessage(online, sendNow);

  const problem = status === "error" ? chatProblem(error) : null;
  useEffect(() => {
    if (problem?.kind === "login") goToLogin();
  }, [problem?.kind, goToLogin]);
  const failed = replyProblem(problem, messages.at(-1) ?? null, waiting !== null);

  // ---- The order ----
  const chatOrder = orderInMessages(messages);
  const [runningOrderId, setRunningOrderId] = useRunningOrder();
  const orderId = chatOrder?.orderId ?? runningOrderId;
  const { order, refresh } = useOrderTracking(orderId, goToLogin);
  const orderReplyId = chatOrder?.replyId ?? (runningOrderId ? GREETING_ID : null);

  const heard = useRef<{ id: string; status: string } | null>(null);
  useEffect(() => {
    if (!order) return;
    if (heard.current?.id === order.order_id && heard.current.status !== order.status) {
      announcer.say(`Order is now ${STATUS_WORD[order.status].toLowerCase()}.`);
    }
    heard.current = { id: order.order_id, status: order.status };
  }, [order, announcer]);

  // ---- What the screen and the voice can ask for ----
  const onYes: SendText = (text, spoken) => {
    setPlacing(true);
    send(text, spoken);
  };
  const retry = () => void regenerate();
  const chatVoice = useChatVoice({ status, messages, bill, send, onYes, problem: failed, retry, waiting: waiting !== null, announcer });

  /** Clears the chat on this device. The tray stays, and so does an order on its way. */
  function newChat() {
    const question = newChatQuestion(bill, order);
    if (question && !window.confirm(question)) return;
    const unsent = waiting?.text ?? unansweredWords(messages);
    cancelWaiting();
    setPlacing(false);
    clearError();
    setMessages([]);
    setTrayChanges([]);
    setRunningOrderId(order && isFinal(order.status) ? null : orderId);
    chatVoice.backToBox(unsent);
    announcer.say("New chat.");
  }

  const actions: ChatActions = {
    send,
    onYes,
    cancelWaiting: () => {
      cancelWaiting();
      setPlacing(false);
      if (waiting) chatVoice.backToBox(waiting.text);
    },
    retry,
    newChat,
    changeCart: async (input: AddToCartInput) => {
      await cart.change(input);
      onTrayChanged(); // with `messages` and `busy` from when the user pressed, not from now
    },
    refreshOrder: refresh,
    cancelOrder: (orderId) => cancelOrder(orderId),
  };

  return (
    <>
      <ChatView
        profile={profile}
        messages={messages}
        busy={busy}
        placing={placing && busy}
        problem={failed}
        waiting={waiting}
        times={times}
        online={online}
        cart={cart.cart}
        bill={bill}
        order={order}
        orderReplyId={orderReplyId}
        chatVoice={chatVoice}
        actions={actions}
      />
      <StatusRegion announcer={announcer} />
    </>
  );
}
