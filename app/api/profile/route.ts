import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { getProfile, updateProfile } from "@/lib/domain/users";
import { errorResponse, readJson } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    return NextResponse.json({ user: await getProfile(db, userId) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    // updateProfile refuses a body that is not an object.
    return NextResponse.json({ user: await updateProfile(db, userId, await readJson(req)) });
  } catch (err) {
    return errorResponse(err);
  }
}
