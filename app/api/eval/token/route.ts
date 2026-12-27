// Fixed contract (requirements section 2): POST {diet, allergens, city, budget?}
// returns 200 {"token": "twg_..."}, usable as the MCP bearer token.

import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { createEvalUser } from "@/lib/domain/users";
import { errorResponse, readJson } from "@/lib/http/respond";

export async function POST(req: NextRequest) {
  try {
    const { token } = await createEvalUser(getDb(), await readJson(req));
    return NextResponse.json({ token });
  } catch (err) {
    return errorResponse(err);
  }
}
