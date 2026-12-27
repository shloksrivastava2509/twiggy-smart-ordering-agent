import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { trackOrder } from "@/lib/domain/orders";
import { errorResponse } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    const { id } = await params;
    return NextResponse.json(await trackOrder({ db, userId }, { order_id: id }));
  } catch (err) {
    return errorResponse(err);
  }
}
