// The order to track when the chat does not name one. On load: the user's newest order, if
// it is still on its way (the chat is not saved on the server, so without this a new tab
// would lose the tracker). A new chat keeps the running order here in the same way.

import { useEffect, useState } from "react";
import { listOrders } from "@/lib/client/api";
import { isFinal } from "./read/order";

export function useRunningOrder(): [string | null, (orderId: string | null) => void] {
  const [orderId, setOrderId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listOrders(controller.signal)
      .then(({ orders }) => {
        const newest = orders[0];
        if (newest && !isFinal(newest.status)) setOrderId(newest.order_id);
      })
      .catch(() => {}); // Without the list there is simply no tracker to restore.
    return () => controller.abort();
  }, []);

  return [orderId, setOrderId];
}
