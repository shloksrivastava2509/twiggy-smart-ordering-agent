import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { revokeToken } from "@/lib/domain/auth";
import { errorResponse } from "@/lib/http/respond";
import { clearSessionCookie, readSessionToken } from "@/lib/http/session";

/** Deletes the session server-side and clears the cookie. Succeeds even if already logged out. */
export async function POST(req: NextRequest) {
  try {
    await revokeToken(getDb(), readSessionToken(req));
    const res = NextResponse.json({ ok: true });
    clearSessionCookie(res);
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
