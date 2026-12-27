import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { searchRestaurants, type SearchInput } from "@/lib/domain/search";
import { boolParam, listParam, numberParam, textParam } from "@/lib/http/request";
import { errorResponse } from "@/lib/http/respond";
import { requireSessionUser } from "@/lib/http/session";

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    const userId = await requireSessionUser(db, req);
    const p = req.nextUrl.searchParams;
    // Text values are cast to the input type; searchRestaurants checks them.
    const input = {
      query: textParam(p, "query"),
      cuisine: textParam(p, "cuisine"),
      veg_only: boolParam(p, "veg_only"),
      max_price: numberParam(p, "max_price"),
      min_rating: numberParam(p, "min_rating"),
      min_spice: numberParam(p, "min_spice"),
      max_spice: numberParam(p, "max_spice"),
      limit: numberParam(p, "limit"),
      avoid_allergens: listParam(p, "avoid_allergens"),
      diet: textParam(p, "diet"),
      max_total: numberParam(p, "max_total"),
      budget_mode: textParam(p, "budget_mode"),
      max_eta_minutes: numberParam(p, "max_eta_minutes"),
    } as SearchInput;
    return NextResponse.json(await searchRestaurants({ db, userId }, input));
  } catch (err) {
    return errorResponse(err);
  }
}
