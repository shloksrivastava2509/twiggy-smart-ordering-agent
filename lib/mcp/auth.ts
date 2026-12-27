// Bearer auth for /mcp. Accepts MCP tokens (from the profile page) and eval tokens
// (from /api/eval/token). Session tokens are refused: they belong in a cookie only.

import type { Queryable } from "@/lib/db/client";
import { verifyToken } from "@/lib/domain/auth";

/** The user id behind an "Authorization: Bearer <token>" header, or null (the caller answers 401). */
export function userIdFromAuthorization(q: Queryable, header: string | null | undefined): Promise<string | null> {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "");
  return verifyToken(q, match?.[1], ["mcp", "eval"]);
}

/**
 * The 401 for a missing or bad bearer token. WWW-Authenticate names the scheme
 * (RFC 6750) and carries no resource_metadata, so clients do not start an OAuth
 * flow this server does not offer.
 */
export function unauthorizedResponse(tokenWasSent: boolean): Response {
  const challenge = tokenWasSent ? 'Bearer realm="twiggy", error="invalid_token"' : 'Bearer realm="twiggy"';
  return Response.json(
    {
      error: {
        code: "UNAUTHORIZED",
        message: tokenWasSent ? "The bearer token is unknown or expired." : "A bearer token is required.",
        next_step: "Send Authorization: Bearer <token>. Get a test token from POST /api/eval/token.",
        details: {},
      },
    },
    { status: 401, headers: { "WWW-Authenticate": challenge } },
  );
}
