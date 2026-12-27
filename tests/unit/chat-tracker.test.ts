// The order tracker's view, the tray and the saved chat (components/chat/read/tracker.ts,
// read/cart.ts, saved-chat.ts). Orders are built with the
// server's own status rules (lib/domain/status.ts) and parsed through the track_order
// schema, so the shape and the timeline are the real ones.
import { describe, expect, it } from "vitest";
import { trackerView } from "@/components/chat/read/tracker";
import type { Bill } from "@/components/chat/read/bill";
import { MAX_QUANTITY, inCart, itemCount, trayState } from "@/components/chat/read/cart";
import { CHAT_STORAGE_KEY, readSavedChat, writeSavedChat } from "@/components/chat/saved-chat";
import type { Cart } from "@/lib/client/api";
import { CHAT_STORAGE_PREFIX } from "@/components/account/logout";
import { MAX_QUANTITY_PER_LINE } from "@/lib/config";
import { canCancel, cancelDeadline, orderStatus, orderTimeline } from "@/lib/domain/status";
import { trackOrderOutput } from "@/lib/tools/schemas";

const placedAt = new Date(2026, 11, 24, 12, 42, 0);
const after = (seconds: number) => new Date(placedAt.getTime() + seconds * 1000);

function orderAt(seconds: number, cancelledAfter: number | null = null) {
  const times = { placedAt, cancelledAt: cancelledAfter === null ? null : after(cancelledAfter), now: after(seconds) };
  return trackOrderOutput.parse({
    order_id: "ord_7k2qx9m4tb",
    status: orderStatus(times),
    timeline: orderTimeline(times),
    placed_at: placedAt,
    estimated_delivery_at: after(180),
    can_cancel: canCancel(times),
    cancel_deadline: cancelDeadline(placedAt),
    restaurant: { id: "R069", name: "Dragon Kitchen 69" },
    items: [
      { dish_id: "D1702", name: "Pav Bhaji", quantity: 1, unit_price: 114, line_total: 114 },
      { dish_id: "D1709", name: "Pani Puri (Special)", quantity: 2, unit_price: 57, line_total: 114 },
    ],
    breakdown: { subtotal: 228, gst: 11, delivery_fee: 30, total: 269 },
    payment_method: "COD",
    delivery_address: "B-14, Lajpat Nagar II, Delhi",
    eta_minutes: 24,
    message: "Status.",
    next_step: "AI only.",
  });
}

describe("trackerView", () => {
  it("shows a new order with times to come and the cancel countdown", () => {
    const view = trackerView(orderAt(0), after(0).getTime());
    expect(view.word).toBe("Placed");
    expect(view.segments.map((s) => `${s.label} ${s.time}`)).toEqual([
      "Placed 12:42",
      "Accepted ~12:42",
      "Preparing ~12:43",
      "On the way ~12:44",
      "Delivered ~12:45",
    ]);
    expect(view.segments.map((s) => s.done)).toEqual([true, false, false, false, false]);
    expect(view.cancel).toEqual({ kind: "open", secondsLeft: 75 });
    expect(view.summary).toBe("₹269 · cash on delivery. Pav Bhaji, Pani Puri (Special) × 2.");
  });

  it("counts down and closes cancelling when the kitchen starts", () => {
    expect(trackerView(orderAt(30), after(30).getTime()).cancel).toEqual({ kind: "open", secondsLeft: 45 });
    const preparing = trackerView(orderAt(80), after(80).getTime());
    expect(preparing.word).toBe("Preparing");
    expect(preparing.segments.find((s) => s.current)?.label).toBe("Preparing");
    expect(preparing.cancel).toEqual({ kind: "closed", at: "12:43 pm" });
  });

  it("closes the button at the deadline even before the next update arrives", () => {
    expect(trackerView(orderAt(70), after(76).getTime()).cancel?.kind).toBe("closed");
  });

  it("shows a cancelled order greyed, with when it was cancelled", () => {
    const view = trackerView(orderAt(40, 30), after(40).getTime());
    expect(view.cancelled).toBe(true);
    expect(view.word).toBe("Cancelled");
    expect(view.cancel).toBeNull();
    expect(view.cancelledAt).toBe("12:42 pm");
    expect(view.segments.every((s) => !s.done)).toBe(true);
    expect(view.segments.map((s) => s.time)).toEqual(["12:42", "12:42", "", "", ""]);
  });

  it("shows a delivered order as done", () => {
    const view = trackerView(orderAt(200), after(200).getTime());
    expect(view.word).toBe("Delivered");
    expect(view.segments.every((s) => s.done)).toBe(true);
  });
});

describe("limits shared with the server", () => {
  it("uses the server's quantity limit", () => {
    expect(MAX_QUANTITY).toBe(MAX_QUANTITY_PER_LINE);
  });

  it("keeps the chat under the key the log-out code removes", () => {
    expect(CHAT_STORAGE_KEY.startsWith(CHAT_STORAGE_PREFIX)).toBe(true);
  });
});

describe("saved chat", () => {
  function memoryStorage() {
    const items = new Map<string, string>();
    return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) };
  }
  const messages = [{ id: "u1", role: "user" as const, parts: [{ type: "text" as const, text: "hi" }] }];
  const chat = { messages, trayChanges: ["call7"] };

  it("gives back this user's chat and the tray changes kept with it", () => {
    const storage = memoryStorage();
    writeSavedChat(storage, "user-1", chat);
    expect(readSavedChat(storage, "user-1")).toEqual(chat);
  });

  it("reads a chat saved before tray changes were kept", () => {
    const storage = memoryStorage();
    storage.setItem(CHAT_STORAGE_KEY, JSON.stringify({ userId: "user-1", messages }));
    expect(readSavedChat(storage, "user-1")).toEqual({ messages, trayChanges: [] });
  });

  it("ignores another user's chat and anything unreadable", () => {
    const storage = memoryStorage();
    writeSavedChat(storage, "user-1", chat);
    expect(readSavedChat(storage, "user-2")).toBeNull();
    storage.setItem(CHAT_STORAGE_KEY, "{not json");
    expect(readSavedChat(storage, "user-1")).toBeNull();
    expect(readSavedChat(memoryStorage(), "user-1")).toBeNull();
  });

  it("does not throw when the browser refuses to save", () => {
    const full = { setItem: () => { throw new Error("QuotaExceededError"); } };
    expect(() => writeSavedChat(full, "user-1", chat)).not.toThrow();
  });
});

describe("tray", () => {
  const cart = (quantities: number[]) =>
    ({ items: quantities.map((quantity, i) => ({ dish_id: `D${i}`, quantity })) }) as unknown as Cart;

  it("counts portions and knows what it holds", () => {
    expect(itemCount(cart([1, 2]))).toBe(3);
    expect(inCart(cart([1]), "D0")).toBe(true);
    expect(inCart(cart([1]), "D9")).toBe(false);
    expect(inCart(null, "D0")).toBe(false);
  });

  it("waits for a yes only while the bill still stands", () => {
    expect(trayState(null)).toBe("not-ordered");
    expect(trayState({ state: "waiting" } as Bill)).toBe("waiting");
    expect(trayState({ state: "second-ask" } as Bill)).toBe("waiting");
    expect(trayState({ state: "out-of-date" } as Bill)).toBe("not-ordered");
    expect(trayState({ state: "placed" } as Bill)).toBe("ordered");
  });
});
