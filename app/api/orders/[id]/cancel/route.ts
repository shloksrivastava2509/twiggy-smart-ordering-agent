import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { cancelOrder } from "@/lib/domain/orders";
import { readOptionalObject } from "@/lib/http/request";
import { errorResponse } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    const { id } = await params;
    const body = await readOptionalObject(req);
    // Only the reason comes from the body; the order id comes from the path.
    const reason = body.reason as string | undefined;
    return NextResponse.json(await cancelOrder({ db, userId }, { order_id: id, reason }));
  } catch (err) {
    return errorResponse(err);
  }
}
