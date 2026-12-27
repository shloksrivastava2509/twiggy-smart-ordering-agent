import { describe, expect, it } from "vitest";
import { CANCEL_WINDOW_SECONDS } from "@/lib/config";
import { canCancel, cancelDeadline, orderStatus, orderTimeline } from "@/lib/domain/status";

const placedAt = new Date("2026-12-24T12:00:00.000Z");
const at = (seconds: number) => new Date(placedAt.getTime() + seconds * 1000);
const live = (seconds: number) => ({ placedAt, cancelledAt: null, now: at(seconds) });

describe("orderStatus (L7: 0 / 20 / 75 / 130 / 180 s)", () => {
  it.each([
    [0, "PLACED"],
    [1, "PLACED"],
    [19, "PLACED"],
    [19.999, "PLACED"],
    [20, "ACCEPTED"],
    [21, "ACCEPTED"],
    [74, "ACCEPTED"],
    [75, "PREPARING"],
    [76, "PREPARING"],
    [129, "PREPARING"],
    [130, "OUT_FOR_DELIVERY"],
    [131, "OUT_FOR_DELIVERY"],
    [179, "OUT_FOR_DELIVERY"],
    [180, "DELIVERED"],
    [181, "DELIVERED"],
    [86_400, "DELIVERED"],
  ])("%f s after placing → %s", (seconds, status) => {
    expect(orderStatus(live(seconds))).toBe(status);
  });

  it("is PLACED if the clock reads slightly before placed_at", () => {
    expect(orderStatus(live(-5))).toBe("PLACED");
  });

  it("is CANCELLED whenever cancelled_at is set", () => {
    expect(orderStatus({ placedAt, cancelledAt: at(10), now: at(10) })).toBe("CANCELLED");
    expect(orderStatus({ placedAt, cancelledAt: at(10), now: at(500) })).toBe("CANCELLED");
  });
});

describe("canCancel (until PREPARING)", () => {
  it("the window is 75 s, derived from the schedule", () => {
    expect(CANCEL_WINDOW_SECONDS).toBe(75);
  });

  it.each([
    [0, true],
    [20, true],
    [74, true],
    [74.999, true],
    [75, false],
    [76, false],
    [180, false],
  ])("%f s → %s", (seconds, allowed) => {
    expect(canCancel(live(seconds))).toBe(allowed);
  });

  it("agrees with the status: allowed exactly while PLACED or ACCEPTED", () => {
    for (let seconds = 0; seconds <= 200; seconds++) {
      const status = orderStatus(live(seconds));
      expect(canCancel(live(seconds))).toBe(status === "PLACED" || status === "ACCEPTED");
    }
  });

  it("an already-cancelled order cannot be cancelled again", () => {
    expect(canCancel({ placedAt, cancelledAt: at(5), now: at(6) })).toBe(false);
  });

  it("the deadline is placed_at + 75 s", () => {
    expect(cancelDeadline(placedAt)).toEqual(at(75));
  });
});

describe("orderTimeline", () => {
  it("lists every step with its time and whether it is reached", () => {
    expect(orderTimeline(live(75))).toEqual([
      { status: "PLACED", at: at(0), reached: true },
      { status: "ACCEPTED", at: at(20), reached: true },
      { status: "PREPARING", at: at(75), reached: true },
      { status: "OUT_FOR_DELIVERY", at: at(130), reached: false },
      { status: "DELIVERED", at: at(180), reached: false },
    ]);
  });

  it("marks all steps reached once delivered", () => {
    expect(orderTimeline(live(180)).every((step) => step.reached)).toBe(true);
  });

  it("shows a cancelled order as the steps before cancelling, then CANCELLED", () => {
    expect(orderTimeline({ placedAt, cancelledAt: at(30), now: at(200) })).toEqual([
      { status: "PLACED", at: at(0), reached: true },
      { status: "ACCEPTED", at: at(20), reached: true },
      { status: "CANCELLED", at: at(30), reached: true },
    ]);
  });
});
