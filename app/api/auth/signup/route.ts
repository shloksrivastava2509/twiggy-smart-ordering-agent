import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { createToken } from "@/lib/domain/auth";
import { createWebUser, getProfile } from "@/lib/domain/users";
import { errorResponse, readJson } from "@/lib/http/respond";
import { setSessionCookie } from "@/lib/http/session";

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await createWebUser(db, await readJson(req));
    const token = await createToken(db, userId, "session");
    const res = NextResponse.json({ user: await getProfile(db, userId) }, { status: 201 });
    setSessionCookie(res, token);
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
