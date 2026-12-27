// Live status for one order. It listens to /api/orders/{id}/events (Server-Sent Events).
// If that stream fails, it asks GET /api/orders/{id} every 5 seconds while the tab is
// visible. Both stop once the order is delivered or cancelled.

import { useCallback, useEffect, useState } from "react";
import { orderEventsUrl, trackOrder, type Order } from "@/lib/client/api";
import { ApiError } from "@/lib/client/fetch";
import { isFinal } from "./read/order";

const POLL_MS = 5000;

export type OrderControl = {
  /** The order's newest status, or null until the first one arrives. */
  order: Order | null;
  /** Asks for the status now, for example right after cancelling. */
  refresh: () => void;
};

export function useOrderTracking(orderId: string | null, onLoggedOut: () => void): OrderControl {
  const [order, setOrder] = useState<Order | null>(null);

  const refresh = useCallback(() => {
    if (!orderId) return;
    trackOrder(orderId)
      .then(setOrder)
      .catch(() => {});
  }, [orderId]);

  useEffect(() => {
    if (!orderId) return;
    let stopped = false;
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function stop() {
      stopped = true;
      source?.close();
      clearTimeout(timer);
    }

    function show(next: Order) {
      if (stopped || next.order_id !== orderId) return;
      setOrder(next);
      if (isFinal(next.status)) stop();
    }

    async function poll() {
      if (stopped) return;
      if (document.visibilityState === "visible") {
        try {
          show(await trackOrder(orderId!));
        } catch (err) {
          if (err instanceof ApiError && err.code === "UNAUTHORIZED") return onLoggedOut();
          if (err instanceof ApiError && err.code === "ORDER_NOT_FOUND") return stop();
        }
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    }

    source = new EventSource(orderEventsUrl(orderId));
    source.addEventListener("status", (event) => show(JSON.parse((event as MessageEvent<string>).data) as Order));
    source.onerror = () => {
      // The browser would reconnect by itself, but polling is simpler to reason about.
      source?.close();
      if (!stopped) poll();
    };
    return stop;
  }, [orderId, onLoggedOut]);

  // An order from an earlier id is not shown while the new one loads.
  return { order: order?.order_id === orderId ? order : null, refresh };
}
