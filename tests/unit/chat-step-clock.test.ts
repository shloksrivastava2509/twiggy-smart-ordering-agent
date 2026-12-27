// Trace timings (components/chat/step-clock.ts): the transport passes every chunk on
// unchanged and the clock times each tool call from its first to its last chunk.
// Also the tray's rule that only the newest request's answer is shown (latest.ts).
import type { UIMessageChunk } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Latest } from "@/components/chat/latest";
import { seconds, StepClock, TimedTransport } from "@/components/chat/step-clock";

afterEach(() => vi.unstubAllGlobals());

const CHUNKS: UIMessageChunk[] = [
  { type: "start" },
  { type: "tool-input-start", toolCallId: "c1", toolName: "view_cart" },
  { type: "tool-input-available", toolCallId: "c1", toolName: "view_cart", input: {} },
  { type: "tool-output-available", toolCallId: "c1", output: { items: [] } },
  { type: "finish" },
];

function sse(chunks: unknown[]): Response {
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

async function readAll(stream: ReadableStream<UIMessageChunk>): Promise<UIMessageChunk[]> {
  const out: UIMessageChunk[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out;
    out.push(value);
  }
}

describe("StepClock", () => {
  it("times a tool call from its first chunk to its output", () => {
    const now = vi.spyOn(performance, "now");
    const clock = new StepClock();
    const heard = vi.fn();
    clock.subscribe(heard);
    now.mockReturnValue(1000);
    clock.note({ type: "tool-input-start", toolCallId: "c1", toolName: "search_restaurants" });
    now.mockReturnValue(1600);
    clock.note({ type: "tool-output-available", toolCallId: "c1", output: {} });
    expect(clock.snapshot().get("c1")).toBeCloseTo(0.6);
    expect(heard).toHaveBeenCalledTimes(1);
    now.mockRestore();
  });

  it("gives no time to a call it never saw start", () => {
    const clock = new StepClock();
    const before = clock.snapshot();
    clock.note({ type: "tool-output-available", toolCallId: "old", output: {} });
    expect(clock.snapshot()).toBe(before);
  });

  it("writes seconds briefly", () => {
    expect(seconds(0.64)).toBe("0.6 s");
    expect(seconds(12.4)).toBe("12 s");
  });
});

describe("TimedTransport", () => {
  it("passes the stream through and notes the step", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sse(CHUNKS)));
    const clock = new StepClock();
    const transport = new TimedTransport(clock);
    const stream = await transport.sendMessages({
      chatId: "chat-1",
      messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: "my tray?" }] }],
      abortSignal: undefined,
      trigger: "submit-message",
      messageId: undefined,
    });
    expect((await readAll(stream)).map((c) => c.type)).toEqual(CHUNKS.map((c) => c.type));
    expect(clock.snapshot().has("c1")).toBe(true);
  });
});

describe("Latest", () => {
  it("uses only the newest request's answer, whatever order the answers arrive in", async () => {
    const latest = new Latest();
    const shown: string[] = [];
    const answer = (value: string, ms: number) => new Promise<string>((resolve) => setTimeout(() => resolve(value), ms));

    async function request(value: string, ms: number) {
      const isNewest = latest.start();
      const result = await answer(value, ms);
      if (isNewest()) shown.push(result);
    }

    // The older request (a reload) answers last; its old tray must not replace the newer one.
    await Promise.all([request("old tray", 30), request("new tray", 5)]);
    expect(shown).toEqual(["new tray"]);
  });
});
