import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { addToCart, clearCart, viewCart, type AddToCartInput } from "@/lib/domain/cart";
import { readObject } from "@/lib/http/request";
import { errorResponse } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    return NextResponse.json(await viewCart({ db, userId }));
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    const body = await readObject(req);
    return NextResponse.json(await addToCart({ db, userId }, body as AddToCartInput));
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    return NextResponse.json(await clearCart({ db, userId }));
  } catch (err) {
    return errorResponse(err);
  }
}
