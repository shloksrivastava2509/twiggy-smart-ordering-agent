// A message written while offline. It waits here, under the chat, and is sent when the
// connection is back. Only one waits at a time, so a second one can never replace it.

import { useEffect, useState } from "react";
import type { SendText, WaitingMessage } from "./chat-types";

/** `first`: a message that already waits. Only the fixture page (/ui/chat) has one. */
export function useWaitingMessage(online: boolean, sendNow: SendText, first: WaitingMessage | null = null) {
  const [waiting, setWaiting] = useState(first);

  useEffect(() => {
    if (!waiting || !online) return;
    const timer = setTimeout(() => {
      setWaiting(null);
      sendNow(waiting.text, waiting.spoken);
    });
    return () => clearTimeout(timer);
  }, [waiting, online, sendNow]);

  const send: SendText = (text, spoken = false) => {
    if (waiting) return; // the buttons and the composer are closed meanwhile
    if (online) sendNow(text, spoken);
    else setWaiting({ text, spoken });
  };

  return { waiting, send, cancelWaiting: () => setWaiting(null) };
}
