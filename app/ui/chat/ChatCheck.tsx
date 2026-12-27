"use client";

import type { ChatStatus } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import { FakeMic } from "@/app/voice-check/fake-recognizer";
import { Announcer, StatusRegion } from "@/components/chat/announcer";
import type { ChatMessage, SendText } from "@/components/chat/chat-types";
import { ChatView, type ChatActions } from "@/components/chat/ChatView";
import { noteTrayChange } from "@/components/chat/read/bill";
import { newChatQuestion, unansweredWords } from "@/components/chat/read/new-chat";
import { isFinal, orderInMessages } from "@/components/chat/read/order";
import { replyProblem } from "@/components/chat/read/problem";
import { GREETING_ID } from "@/components/chat/read/results";
import { toolCalls } from "@/components/chat/read/tools";
import type { SavedChat } from "@/components/chat/saved-chat";
import { useBill } from "@/components/chat/useBill";
import { useChatVoice } from "@/components/chat/useChatVoice";
import { useSavedChat } from "@/components/chat/useSavedChat";
import { useWaitingMessage } from "@/components/chat/useWaitingMessage";
import { AI_BUSY } from "@/components/voice/voice-copy";
import type { AddToCartInput } from "@/lib/client/api";
import { ApiError } from "@/lib/client/fetch";
import { CheckPanel, FIRST_PLAN } from "./CheckPanel";
import { answer, changeTray, LONG_REPLY, orderAt, streamSteps, trayOf } from "./pretend";
import type { ChatState, MicChoice } from "./states";

/** The real app shows new words every 50 ms at most (ChatScreen, throttle). */
const STEP_MS = 50;
/** How long the pretend server takes to save a tray change, or to fail. */
const SAVE_MS = 400;
const FAIL_MS = 1500;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One state of the chat screen, with a pretend server and a scripted microphone behind its buttons. */
export function ChatCheck({ state, mic }: { state: ChatState; mic: MicChoice }) {
  const [messages, setMessages] = useState(state.messages);
  const [trayChanges, setTrayChanges] = useState<readonly string[]>([]);
  const [cart, setCart] = useState(state.cart);
  const [order, setOrder] = useState(state.order);
  const [busy, setBusy] = useState(state.busy);
  const [placing, setPlacing] = useState(state.placing);
  const [problem, setProblem] = useState(state.problem);
  const [saving, setSaving] = useState(false);
  const [announcer] = useState(() => new Announcer());

  // ---- The check panel's controls ----
  const [plan, setPlan] = useState(FIRST_PLAN);
  const [fakeMic] = useState(() => new FakeMic(plan));
  useEffect(() => fakeMic.use(plan), [fakeMic, plan]);
  const [failNext, setFailNext] = useState(false);
  const [offline, setOffline] = useState(state.offline);

  // The real hook, so a reload of this page keeps the chat and its cancelled bills.
  const restore = useCallback((saved: SavedChat) => {
    setMessages(saved.messages as ChatMessage[]);
    setTrayChanges(saved.trayChanges);
  }, []);
  useSavedChat(`check ${state.id}`, messages, trayChanges, restore, busy);

  const onTrayChanged = () => setTrayChanges((changes) => noteTrayChange(changes, messages, busy));
  const bill = useBill({ messages, busy, cart, cartCurrent: !saving, trayChanges, onTrayChanged });

  // ---- The pretend Genie ----
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  useEffect(() => () => clearInterval(timer.current), []);

  /** Shows a reply step by step, as it would arrive from the real server. */
  function stream(chat: ChatMessage[], parts: ChatMessage["parts"]) {
    const id = crypto.randomUUID();
    const steps = streamSteps(parts);
    let next = 0;
    setProblem(null);
    setMessages(chat);
    setBusy(true);
    timer.current = setInterval(() => {
      if (next < steps.length) {
        setMessages([...chat, { id, role: "assistant", parts: steps[next] }]);
        next += 1;
        return;
      }
      clearInterval(timer.current);
      setBusy(false);
      setPlacing(false);
      if (parts.some((part) => part.type === "tool-place_order" && !("error" in (part as { output: object }).output))) {
        setOrder(orderAt(cart.items, cart.restaurant!, new Date(), new Date()));
        setCart(trayOf(cart, null, []));
      }
    }, STEP_MS);
  }

  /** The AI service does not answer. The next reply works again. */
  async function fail(chat: ChatMessage[]) {
    setProblem(null);
    setMessages(chat);
    setBusy(true);
    setFailNext(false);
    await pause(FAIL_MS);
    setBusy(false);
    setPlacing(false);
    setProblem({ kind: "retry", text: AI_BUSY });
  }

  function withQuestion(text: string, spoken = false): ChatMessage[] {
    const metadata = { at: new Date().toISOString(), spoken };
    return [...messages, { id: crypto.randomUUID(), role: "user", metadata, parts: [{ type: "text", text }] }];
  }

  const sendNow: SendText = (text, spoken) => {
    if (busy) return;
    const chat = withQuestion(text, spoken);
    if (failNext) fail(chat);
    else stream(chat, answer(text, cart, bill, state.picks, new Date()));
  };
  const { waiting, send, cancelWaiting } = useWaitingMessage(!offline, sendNow, state.waiting);
  const onYes: SendText = (text, spoken) => {
    setPlacing(true);
    send(text, spoken);
  };

  // ---- The pretend tray and order ----
  async function changeCart(input: AddToCartInput) {
    setSaving(true);
    await pause(SAVE_MS);
    setSaving(false);
    const dish = state.menu.find((d) => d.item.dish_id === input.dish_id)!;
    if (cart.restaurant && cart.restaurant.id !== dish.restaurant.id && !input.replace_cart) {
      throw new ApiError("CART_HAS_OTHER_RESTAURANT", "", "", 409);
    }
    setCart(changeTray(cart, input, dish));
    onTrayChanged();
  }

  async function cancelOrder() {
    await pause(SAVE_MS);
    if (state.cancelRefused) throw new ApiError("CANNOT_CANCEL", "", "", 409);
    if (order) setOrder(orderAt(state.cart.items, order.restaurant, new Date(order.placed_at), new Date(), new Date()));
  }

  // ---- The voice, joined as in the real screen ----
  const status: ChatStatus = busy ? "streaming" : problem ? "error" : "ready";
  const failed = replyProblem(problem, messages.at(-1) ?? null, waiting !== null);
  const retry = () => stream(messages, state.picks);
  const createRecognizer = mic === "real" ? undefined : fakeMic.recognizer;
  const chatVoice = useChatVoice({ status, messages, bill, send, onYes, problem: failed, retry, waiting: waiting !== null, announcer, createRecognizer });
  const available = chatVoice.voice.available && mic !== "none";

  /** As in ChatScreen. */
  function newChat() {
    const question = newChatQuestion(bill, order);
    if (question && !window.confirm(question)) return;
    const unsent = waiting?.text ?? unansweredWords(messages);
    cancelWaiting();
    setPlacing(false);
    setProblem(null);
    setMessages([]);
    setTrayChanges([]);
    if (order && isFinal(order.status)) setOrder(null);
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
    changeCart,
    refreshOrder: () => {},
    cancelOrder,
  };
  const calls = messages.flatMap(toolCalls).filter((call) => call.status !== "running");
  return (
    <>
      <ChatView
        profile={state.profile}
        messages={messages}
        busy={busy}
        placing={placing && busy}
        problem={failed}
        waiting={waiting}
        times={new Map(calls.map((call, i) => [call.id, 0.3 + (i % 4) * 0.4]))}
        online={!offline}
        cart={cart}
        bill={bill}
        order={order}
        orderReplyId={orderInMessages(messages)?.replyId ?? (order ? GREETING_ID : null)}
        chatVoice={{ ...chatVoice, voice: { ...chatVoice.voice, available } }}
        actions={actions}
      />
      <StatusRegion announcer={announcer} />
      <CheckPanel
        state={state}
        mic={mic}
        plan={plan}
        onPlan={setPlan}
        failNext={failNext}
        onFailNext={setFailNext}
        offline={offline}
        onOffline={setOffline}
        busy={busy}
        onLongReply={() => stream(withQuestion("Tell me about pav bhaji"), [{ type: "text", text: LONG_REPLY }])}
      />
    </>
  );
}
