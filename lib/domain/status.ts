// Order status is derived, not stored: it is a pure function of placed_at,
// cancelled_at and the current time (amendment L7 schedule in lib/config.ts).
// Callers pass `now` from the database so there is one clock.

import { CANCEL_WINDOW_SECONDS, STATUS_SCHEDULE, type ScheduledStatus } from "@/lib/config";

export type OrderStatus = ScheduledStatus | "CANCELLED";

export type OrderTimes = {
  placedAt: Date;
  cancelledAt: Date | null;
  now: Date;
};

export type TimelineEntry = { status: OrderStatus; at: Date; reached: boolean };

function secondsAfter(start: Date, end: Date): number {
  return (end.getTime() - start.getTime()) / 1000;
}

function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1000);
}

/** The last scheduled status whose offset has passed. Before placed_at, that is PLACED. */
function scheduledStatusAt(elapsedSeconds: number): ScheduledStatus {
  let status = STATUS_SCHEDULE[0].status;
  for (const entry of STATUS_SCHEDULE) {
    if (entry.offsetSeconds <= elapsedSeconds) status = entry.status;
  }
  return status;
}

export function orderStatus({ placedAt, cancelledAt, now }: OrderTimes): OrderStatus {
  if (cancelledAt) return "CANCELLED";
  return scheduledStatusAt(secondsAfter(placedAt, now));
}

/** Cancelling is allowed strictly before PREPARING is reached. */
export function canCancel({ placedAt, cancelledAt, now }: OrderTimes): boolean {
  if (cancelledAt) return false;
  return secondsAfter(placedAt, now) < CANCEL_WINDOW_SECONDS;
}

export function cancelDeadline(placedAt: Date): Date {
  return addSeconds(placedAt, CANCEL_WINDOW_SECONDS);
}

/**
 * Every scheduled step with its time and whether it has been reached.
 * A cancelled order shows the steps reached before cancelling, then CANCELLED.
 */
export function orderTimeline({ placedAt, cancelledAt, now }: OrderTimes): TimelineEntry[] {
  const steps = STATUS_SCHEDULE.map((entry) => ({
    status: entry.status as OrderStatus,
    at: addSeconds(placedAt, entry.offsetSeconds),
  }));

  if (!cancelledAt) {
    return steps.map((step) => ({ ...step, reached: step.at.getTime() <= now.getTime() }));
  }

  const beforeCancel = steps
    .filter((step) => step.at.getTime() <= cancelledAt.getTime())
    .map((step) => ({ ...step, reached: true }));
  return [...beforeCancel, { status: "CANCELLED", at: cancelledAt, reached: true }];
}
