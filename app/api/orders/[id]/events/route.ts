// GET /api/orders/[id]/events: live order status as Server-Sent Events (amendment L1).
// Sends the current status at once, then each change, with a heartbeat comment about
// every 15 s, and closes at DELIVERED or CANCELLED. The browser's EventSource
// reconnects by itself and gets the current status again.
//
// Status is derived from the database clock by trackOrder, so this route only has to
// look again now and then. Each look is one short query on a pooled connection: no
// connection or transaction is held while waiting.

import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { safeErrorMessage } from "@/lib/db/safe-error";
import type { Ctx } from "@/lib/domain/context";
import { trackOrder, type TrackResult } from "@/lib/domain/orders";
import { errorResponse } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";
import { trackOrderOutput } from "@/lib/tools/schemas";

export const maxDuration = 300;

/** Look at least this often, because a cancellation can happen at any moment. */
const CHECK_EVERY_MS = 3000;
/** Never look again sooner than this. */
const MIN_WAIT_MS = 250;
const HEARTBEAT_MS = 15000;
/** Close a little before maxDuration; the browser reconnects. An order lasts about 180 s anyway. */
const STREAM_LIMIT_MS = 290_000;
const FINAL_STATUSES = new Set(["DELIVERED", "CANCELLED"]);

/** Waits `ms`, or less if `signal` aborts. Always clears its timer, so nothing is left behind. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

/** Until just after the next scheduled status, but never longer than CHECK_EVERY_MS. */
function waitBeforeNextCheck(order: TrackResult): number {
  const next = order.timeline.find((entry) => !entry.reached);
  if (!next) return CHECK_EVERY_MS;
  const untilNext = next.at.getTime() - Date.now() + MIN_WAIT_MS;
  return Math.min(CHECK_EVERY_MS, Math.max(MIN_WAIT_MS, untilNext));
}

function statusEvent(order: TrackResult): string {
  // The track_order shape, with dates as ISO strings.
  return `event: status\ndata: ${JSON.stringify(trackOrderOutput.parse(order))}\n\n`;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let ctx: Ctx;
  let first: TrackResult;
  try {
    const db = getDb();
    ctx = { db, userId: await requireSessionUser(db, req) };
    // Someone else's order, or no such order, gives ORDER_NOT_FOUND (404).
    first = await trackOrder(ctx, { order_id: id });
  } catch (err) {
    return errorResponse(err);
  }

  // Aborted when the client disconnects (request signal or stream cancel) or the loop ends.
  const stop = new AbortController();
  req.signal.addEventListener("abort", () => stop.abort(), { once: true });
  const encoder = new TextEncoder();

  async function run(controller: ReadableStreamDefaultController<Uint8Array>) {
    const write = (text: string) => controller.enqueue(encoder.encode(text));
    const startedAt = Date.now();
    let last = first;
    let lastWrite = Date.now();
    try {
      write(`retry: ${CHECK_EVERY_MS}\n\n`);
      write(statusEvent(last));
      while (!FINAL_STATUSES.has(last.status) && Date.now() - startedAt < STREAM_LIMIT_MS) {
        await sleep(waitBeforeNextCheck(last), stop.signal);
        if (stop.signal.aborted) break;
        const current = await trackOrder(ctx, { order_id: id });
        if (current.status !== last.status) {
          write(statusEvent(current));
          lastWrite = Date.now();
        } else if (Date.now() - lastWrite >= HEARTBEAT_MS) {
          write(": heartbeat\n\n");
          lastWrite = Date.now();
        }
        last = current;
      }
    } catch (err) {
      // A database error mid-stream: close; the browser reconnects and starts again.
      if (!stop.signal.aborted) console.error("Order events failed:", safeErrorMessage(err));
    } finally {
      stop.abort();
      try {
        controller.close();
      } catch {
        // Already closed because the client went away.
      }
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      void run(controller);
    },
    cancel() {
      stop.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
