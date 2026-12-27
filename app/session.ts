// Who is signed in, for server pages. It reads the session cookie and checks it with
// verifyToken, the same check the API routes use (lib/http/session.ts), so the auth
// logic exists once. Server only: next/headers cannot be imported in the browser.

import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME } from "@/lib/config";
import { getDb } from "@/lib/db/client";
import { verifyToken } from "@/lib/domain/auth";

/** The signed-in user's id, or null for a visitor or an expired or unknown session. */
export async function currentUserId(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null; // no cookie: signed out, and no database work
  return verifyToken(getDb(), token, ["session"]);
}
