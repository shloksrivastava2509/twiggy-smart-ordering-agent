import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { authenticate, createToken } from "@/lib/domain/auth";
import { asBody, getProfile } from "@/lib/domain/users";
import { errorResponse, readJson } from "@/lib/http/respond";
import { setSessionCookie } from "@/lib/http/session";

export async function POST(req: NextRequest) {
  try {
    const db = getDb();
    const body = asBody(await readJson(req));
    const userId = await authenticate(db, body.email, body.password);
    const token = await createToken(db, userId, "session");
    const res = NextResponse.json({ user: await getProfile(db, userId) });
    setSessionCookie(res, token);
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
