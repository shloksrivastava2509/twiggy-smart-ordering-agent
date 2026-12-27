import { describe, expect, it } from "vitest";
import { z } from "zod";
import { choosePicks } from "@/components/chat/read/picks";
import type { Ctx } from "@/lib/domain/context";
import { createTurnState, runGuarded } from "@/lib/genie/guards";
import { optionsOnScreen } from "@/lib/genie/options";
import type { Tool } from "@/lib/tools/registry";
import { dish, restaurant, searchOutput } from "./chat-fixtures";

const chaat = restaurant("R1", "Chaat Corner 45", [dish("D1", "Pav Bhaji (Combo)", 244), dish("D2", "Pav Bhaji (Regular)", 173)]);
const dragon = restaurant("R2", "Dragon Kitchen 69", [dish("D3", "Pav Bhaji (Regular)", 150), dish("D4", "Vada Pav", 120)]);
const sweet = restaurant("R3", "Sweet House 27", [dish("D5", "Veg Manchurian (Large)", 223), dish("D6", "Chilli Paneer", 223)]);
type Found = Parameters<typeof searchOutput>[0][number];
const ids = (restaurants: Found[]) =>
  optionsOnScreen<Found["matching_dishes"][number], Found>(restaurants).map((o) => o.dish.id);

describe("optionsOnScreen", () => {
  it("prefers different restaurants and different dishes", () => {
    expect(ids([chaat, dragon, sweet])).toEqual(["D1", "D5", "D4"]);
  });

  it("still fills three when every match is the same dish", () => {
    const more = restaurant("R4", "Pav House", [dish("D7", "Pav Bhaji", 160)]);
    expect(ids([chaat, more])).toEqual(["D1", "D7", "D2"]);
  });

  it("never puts a dish over a limit before one that fits", () => {
    const slow = restaurant("R5", "Slow Kitchen", [dish("D8", "Thali", 200, { exceeds_user_eta_limit: true })]);
    expect(ids([slow, chaat])).toEqual(["D1", "D2", "D8"]);
  });

  it("is empty when nothing was found", () => {
    expect(ids([])).toEqual([]);
  });
});

describe("Genie and the cards", () => {
  it("get the same dishes in the same order", async () => {
    const output = searchOutput([chaat, dragon, sweet]);
    const tool = {
      name: "search_restaurants",
      inputSchema: z.object({}),
      run: async () => ({ ok: true, data: output }),
    } as unknown as Tool;
    const state = createTurnState("something spicy", { allergens: [], diet: null, budget: null, maxEtaMinutes: null }, "English");
    const reply = await runGuarded(tool, {} as Ctx, {}, state);

    const told = reply.options_on_screen as { number: number; dish_id: string; single_unit_total: number }[];
    const cards = choosePicks(reply as unknown as typeof output);
    expect(told.map((o) => o.number)).toEqual([1, 2, 3]);
    expect(told.map((o) => o.dish_id)).toEqual(cards.map((c) => c.dishId));
    expect(told.map((o) => o.single_unit_total)).toEqual(cards.map((c) => c.allIn));
  });
});
