// How long each of Genie's steps took, for the trace ("0.6 s"). The chat stream does not
// carry times, so the browser notes when each tool call's first and last chunks arrive.
// Steps restored from an earlier visit have no time and show none.

import { DefaultChatTransport, type UIMessageChunk } from "ai";
import type { ChatMessage } from "./chat-types";

/** Seconds per tool call id. A new Map on every change, so React sees the change. */
export type StepTimes = ReadonlyMap<string, number>;

export class StepClock {
  private starts = new Map<string, number>();
  private times: StepTimes = new Map();
  private listeners = new Set<() => void>();

  /** Called for every chunk of the stream. */
  note(chunk: UIMessageChunk): void {
    if (chunk.type === "tool-input-start" || chunk.type === "tool-input-available") {
      if (!this.starts.has(chunk.toolCallId)) this.starts.set(chunk.toolCallId, performance.now());
    }
    if (chunk.type === "tool-output-available" || chunk.type === "tool-output-error") {
      const start = this.starts.get(chunk.toolCallId);
      if (start === undefined || this.times.has(chunk.toolCallId)) return;
      this.times = new Map(this.times).set(chunk.toolCallId, (performance.now() - start) / 1000);
      this.listeners.forEach((listener) => listener());
    }
  }

  // For useSyncExternalStore.
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = (): StepTimes => this.times;
}

const NO_TIMES: StepTimes = new Map();
/** On the server there are no times. */
export const serverSnapshot = (): StepTimes => NO_TIMES;

/** The normal /api/chat transport, with every chunk shown to the clock on its way through. */
export class TimedTransport extends DefaultChatTransport<ChatMessage> {
  constructor(private clock: StepClock) {
    super();
  }

  override async sendMessages(options: Parameters<DefaultChatTransport<ChatMessage>["sendMessages"]>[0]) {
    const stream = await super.sendMessages(options);
    const clock = this.clock;
    return stream.pipeThrough(
      new TransformStream<UIMessageChunk, UIMessageChunk>({
        transform(chunk, controller) {
          clock.note(chunk);
          controller.enqueue(chunk);
        },
      }),
    );
  }
}

/** "0.6 s", "12 s". */
export function seconds(value: number): string {
  return value < 10 ? `${value.toFixed(1)} s` : `${Math.round(value)} s`;
}
