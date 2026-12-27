import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { placeOrder, type PlaceInput } from "@/lib/domain/checkout";
import { listOrders } from "@/lib/domain/orders";
import { readObject } from "@/lib/http/request";
import { errorResponse } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    const body = await readObject(req);
    return NextResponse.json(await placeOrder({ db, userId }, body as PlaceInput), { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    return NextResponse.json(await listOrders({ db, userId }));
  } catch (err) {
    return errorResponse(err);
  }
}
