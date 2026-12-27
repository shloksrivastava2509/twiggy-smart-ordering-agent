import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { createToken } from "@/lib/domain/auth";
import { errorResponse } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    return NextResponse.json({ token: await createToken(db, userId, "mcp") }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
