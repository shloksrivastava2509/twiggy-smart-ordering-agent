// track_order and cancel_order (docs/plan.md section 2.5 items 7-8).
// Status is derived from placed_at, cancelled_at and the database clock
// (lib/domain/status.ts), so no background job is needed.

import { hasNul } from "./plain-text";
import { CANCEL_WINDOW_SECONDS, DELIVERY_AFTER_SECONDS } from "@/lib/config";
import type { Queryable } from "@/lib/db/client";
import type { Ctx } from "./context";
import { DomainError } from "./errors";
import type { PriceBreakdown } from "./pricing";
import { cancelDeadline, canCancel, orderStatus, orderTimeline, type OrderStatus, type TimelineEntry } from "./status";

const ORDER_ID_MAX_LENGTH = 40;
const CANCEL_REASON_MAX_LENGTH = 200;

type OrderRow = {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  subtotal: number;
  gst: number;
  delivery_fee: number;
  total: number;
  payment_method: string;
  delivery_address: string | null;
  eta_minutes: number;
  placed_at: Date;
  cancelled_at: Date | null;
  db_now: Date;
};

export type TrackResult = {
  order_id: string;
  status: OrderStatus;
  timeline: TimelineEntry[];
  placed_at: Date;
  estimated_delivery_at: Date;
  can_cancel: boolean;
  cancel_deadline: Date;
  restaurant: { id: string; name: string };
  items: Array<{ dish_id: string; name: string; quantity: number; unit_price: number; line_total: number }>;
  breakdown: PriceBreakdown;
  payment_method: string;
  delivery_address: string | null;
  eta_minutes: number;
  message: string;
  next_step: string;
};

function orderNotFound(orderId: string): DomainError {
  return new DomainError("ORDER_NOT_FOUND", `No order ${orderId} for this user.`, "Call track_order without order_id to see the latest order.");
}

function checkOrderId(orderId: unknown): string {
  if (typeof orderId !== "string" || orderId.trim() === "" || orderId.length > ORDER_ID_MAX_LENGTH || hasNul(orderId)) {
    throw new DomainError("INVALID_INPUT", "order_id must be an order id such as ord_ab12cd34ef.", "Fix the argument and call again.");
  }
  return orderId;
}

const ORDER_SELECT = `
  SELECT o.id, o.restaurant_id, r.name AS restaurant_name, o.subtotal, o.gst, o.delivery_fee, o.total,
         o.payment_method, o.delivery_address, o.eta_minutes, o.placed_at, o.cancelled_at, now() AS db_now
    FROM orders o JOIN restaurants r ON r.id = o.restaurant_id`;

async function loadOrder(q: Queryable, userId: string, orderId: string | null): Promise<OrderRow | null> {
  const rows = orderId
    ? await q.query<OrderRow>(`${ORDER_SELECT} WHERE o.user_id = $1 AND o.id = $2`, [userId, orderId])
    : await q.query<OrderRow>(`${ORDER_SELECT} WHERE o.user_id = $1 ORDER BY o.placed_at DESC, o.id DESC LIMIT 1`, [userId]);
  return rows[0] ?? null;
}

function trackNextStep(status: OrderStatus, cancellable: boolean, deadline: Date): string {
  if (status === "CANCELLED") return "The order is cancelled; nothing more will happen.";
  if (status === "DELIVERED") return "The order is delivered.";
  if (cancellable) return `Tell the user the status. It can be cancelled with cancel_order until ${deadline.toISOString()} if the user asks.`;
  return "Tell the user the status. It is being prepared or on its way, so it can no longer be cancelled.";
}

export async function trackOrder(ctx: Ctx, input: { order_id?: string | null } = {}): Promise<TrackResult> {
  const orderId = input.order_id == null ? null : checkOrderId(input.order_id);
  const order = await loadOrder(ctx.db, ctx.userId, orderId);
  if (!order) {
    if (orderId) throw orderNotFound(orderId);
    throw new DomainError("NO_ORDERS", "This user has no orders yet.", "Nothing to track. Help the user find a dish with search_restaurants.");
  }

  const items = await ctx.db.query<{ dish_id: string; name: string; quantity: number; unit_price: number }>(
    `SELECT dish_id, name, quantity, unit_price FROM order_items WHERE order_id = $1 ORDER BY dish_id`,
    [order.id],
  );
  const times = { placedAt: order.placed_at, cancelledAt: order.cancelled_at, now: order.db_now };
  const status = orderStatus(times);
  const cancellable = canCancel(times);
  const deadline = cancelDeadline(order.placed_at);

  return {
    order_id: order.id,
    status,
    timeline: orderTimeline(times),
    placed_at: order.placed_at,
    estimated_delivery_at: new Date(order.placed_at.getTime() + DELIVERY_AFTER_SECONDS * 1000),
    can_cancel: cancellable,
    cancel_deadline: deadline,
    restaurant: { id: order.restaurant_id, name: order.restaurant_name },
    items: items.map((i) => ({ ...i, line_total: i.unit_price * i.quantity })),
    breakdown: { subtotal: order.subtotal, gst: order.gst, delivery_fee: order.delivery_fee, total: order.total },
    payment_method: order.payment_method,
    delivery_address: order.delivery_address,
    eta_minutes: order.eta_minutes,
    message: `Order ${order.id} from ${order.restaurant_name} is ${status}.`,
    next_step: trackNextStep(status, cancellable, deadline),
  };
}

// ---------------------------------------------------------------------------
// cancel_order

export type CancelResult = { order_id: string; status: "CANCELLED"; cancelled_at: Date; message: string; next_step: string };

export async function cancelOrder(ctx: Ctx, input: { order_id: string; reason?: string | null }): Promise<CancelResult> {
  const orderId = checkOrderId(input.order_id);
  const reason = input.reason == null ? null : String(input.reason).slice(0, CANCEL_REASON_MAX_LENGTH);

  // One statement checks and cancels, so two cancels (or a cancel at the deadline)
  // cannot both succeed. The window is measured with the database clock.
  const [cancelled] = await ctx.db.query<{ cancelled_at: Date }>(
    `UPDATE orders SET cancelled_at = now(), cancel_reason = $3
      WHERE id = $1 AND user_id = $2 AND cancelled_at IS NULL
        AND now() - placed_at < make_interval(secs => $4)
      RETURNING cancelled_at`,
    [orderId, ctx.userId, reason, CANCEL_WINDOW_SECONDS],
  );
  if (cancelled) {
    return {
      order_id: orderId,
      status: "CANCELLED",
      cancelled_at: cancelled.cancelled_at,
      message: `Order ${orderId} is cancelled. Nothing is charged (cash on delivery).`,
      next_step: "Tell the user the order is cancelled.",
    };
  }

  // Nothing was updated: find out why.
  const order = await loadOrder(ctx.db, ctx.userId, orderId);
  if (!order) throw orderNotFound(orderId);
  if (order.cancelled_at) {
    throw new DomainError("ALREADY_CANCELLED", `Order ${orderId} was already cancelled.`, "Tell the user it is already cancelled.");
  }
  const status = orderStatus({ placedAt: order.placed_at, cancelledAt: null, now: order.db_now });
  throw new DomainError(
    "CANNOT_CANCEL",
    `Order ${orderId} is ${status}; orders can be cancelled only before PREPARING.`,
    "Tell the user the order can no longer be cancelled.",
    { status },
  );
}

// ---------------------------------------------------------------------------
// list orders (web order history)

const ORDER_LIST_LIMIT = 20;

export type OrderSummary = {
  order_id: string;
  status: OrderStatus;
  restaurant: { id: string; name: string };
  total: number;
  placed_at: Date;
  can_cancel: boolean;
};

/** The user's latest orders, newest first. */
export async function listOrders(ctx: Ctx): Promise<{ orders: OrderSummary[] }> {
  const rows = await ctx.db.query<OrderRow>(
    `${ORDER_SELECT} WHERE o.user_id = $1 ORDER BY o.placed_at DESC, o.id DESC LIMIT $2`,
    [ctx.userId, ORDER_LIST_LIMIT],
  );
  return {
    orders: rows.map((o) => {
      const times = { placedAt: o.placed_at, cancelledAt: o.cancelled_at, now: o.db_now };
      return {
        order_id: o.id,
        status: orderStatus(times),
        restaurant: { id: o.restaurant_id, name: o.restaurant_name },
        total: o.total,
        placed_at: o.placed_at,
        can_cancel: canCancel(times),
      };
    }),
  };
}
