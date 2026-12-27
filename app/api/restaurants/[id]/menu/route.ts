import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { getMenu, type MenuInput } from "@/lib/domain/menu";
import { listParam, numberParam, textParam } from "@/lib/http/request";
import { errorResponse } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    const { id } = await params;
    const p = req.nextUrl.searchParams;
    const input = {
      restaurant_id: id,
      avoid_allergens: listParam(p, "avoid_allergens"),
      diet: textParam(p, "diet"),
      max_total: numberParam(p, "max_total"),
      budget_mode: textParam(p, "budget_mode"),
      max_eta_minutes: numberParam(p, "max_eta_minutes"),
    } as MenuInput;
    return NextResponse.json(await getMenu({ db, userId }, input));
  } catch (err) {
    return errorResponse(err);
  }
}
