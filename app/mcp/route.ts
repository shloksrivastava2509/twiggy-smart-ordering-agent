// /mcp: MCP over Streamable HTTP. Bearer auth runs first; then the SDK serves the
// request with a fresh server bound to that user. Stateless, so 2025-era clients
// get 405 for GET and DELETE (no session stream), which they handle.

import { createMcpHandler } from "@modelcontextprotocol/server";
import { getDb } from "@/lib/db/client";
import { safeErrorMessage } from "@/lib/db/safe-error";
import { errorResponse } from "@/lib/http/respond";
import { unauthorizedResponse, userIdFromAuthorization } from "@/lib/mcp/auth";
import { createMcpServer } from "@/lib/mcp/server";

const handler = createMcpHandler(
  ({ authInfo }) => {
    const userId = authInfo?.extra?.userId;
    // Unreachable: serve() always passes the user. Fail closed if that ever changes.
    if (typeof userId !== "string") throw new Error("MCP request without an authenticated user");
    return createMcpServer({ db: getDb(), userId });
  },
  { onerror: (err) => console.error("MCP error:", safeErrorMessage(err)) },
);

async function serve(req: Request): Promise<Response> {
  try {
    const header = req.headers.get("authorization");
    const userId = await userIdFromAuthorization(getDb(), header);
    if (!userId) return unauthorizedResponse(Boolean(header));
    return await handler.fetch(req, { authInfo: { token: "", clientId: "twiggy", scopes: [], extra: { userId } } });
  } catch (err) {
    // For example the database is unreachable: a generic 500, details only in the log.
    return errorResponse(err);
  }
}

export { serve as GET, serve as POST, serve as DELETE };
