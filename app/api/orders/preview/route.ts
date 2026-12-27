import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { previewOrder, type PreviewInput } from "@/lib/domain/checkout";
import { readOptionalObject } from "@/lib/http/request";
import { errorResponse } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    const body = await readOptionalObject(req);
    return NextResponse.json(await previewOrder({ db, userId }, body as PreviewInput));
  } catch (err) {
    return errorResponse(err);
  }
}
