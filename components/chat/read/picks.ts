// Genie's picks: up to three dishes from a search, with a headline and the chips
// for what was applied (specs/chat.md 4, specs/dish-tile.md).

import type { UIMessage } from "ai";
import { optionsOnScreen } from "@/lib/genie/options";
import { appliedChips, type Chip } from "./applied";
import { rupees } from "./format";
import { resultOf, toolCalls, type SearchInput, type SearchOutput } from "./tools";

export type PickDish = {
  dishId: string;
  /** The full data name, with any variant: "Pani Puri (Special)". */
  name: string;
  cuisine: string;
  restaurantId: string;
  restaurantName: string;
  restaurantRating: number;
  etaMinutes: number;
  vegType: string;
  spice: number;
  allergens: string[];
  /** What one portion costs all-in: price + GST + delivery. */
  allIn: number;
};

export type Picks = {
  /** The search's tool call id, so the board knows which picks it shows. */
  id: string;
  title: string;
  sub: string | null;
  chips: Chip[];
  /** The allergen tags applied, ticked on each card as "No peanut". */
  avoided: string[];
  /** The diet applied, sent with an add from a card so the server checks it too. */
  diet: SearchOutput["applied"]["diet"];
  dishes: PickDish[];
};

type Restaurant = SearchOutput["restaurants"][number];
type Dish = Restaurant["matching_dishes"][number];

function toPick(restaurant: Restaurant, dish: Dish): PickDish {
  return {
    dishId: dish.id,
    name: dish.name,
    cuisine: restaurant.cuisine,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    restaurantRating: restaurant.rating,
    etaMinutes: dish.eta_minutes,
    vegType: dish.veg_type,
    spice: dish.spice_level,
    allergens: dish.allergens,
    allIn: dish.single_unit_total,
  };
}

/** The dishes on the cards: the same three, in the same order, that Genie was told are on screen. */
export function choosePicks(output: SearchOutput): PickDish[] {
  return optionsOnScreen<Dish, Restaurant>(output.restaurants).map((o) => toPick(o.restaurant, o.dish));
}

/** "3 spicy veg picks under ₹300", "1 pick for “paneer biryani”". */
export function picksTitle(n: number, input: SearchInput, output: SearchOutput): string {
  const query = input.query?.trim();
  if (output.match_quality === "none") return query ? `Nothing matched “${query}”` : "Nothing matched exactly";
  const words = [String(n)];
  if ((input.min_spice ?? 0) >= 3) words.push("spicy");
  if (output.applied.diet === "veg" || output.applied.diet === "jain") words.push("veg");
  words.push(n === 1 ? "pick" : "picks");
  // "spicy veg" is already said by the words above; only a dish or cuisine adds something.
  const namesFood = output.applied.query_words.length > 0 || output.applied.cuisines.length > 0;
  if (query && namesFood) words.push(`for “${query}”`);
  if (output.applied.max_total !== null) words.push(`under ${rupees(output.applied.max_total)}`);
  return words.join(" ");
}

function picksSub(n: number, output: SearchOutput, emptyBefore: boolean): string | null {
  if (output.match_quality === "none" || emptyBefore) return `${n === 1 ? "A pick" : `${n} picks`} that fit you instead`;
  if (output.match_quality === "partial") return "Close matches";
  return null;
}

/**
 * The picks a reply shows: from its last search that found dishes. If a search before
 * it in the same reply found nothing, the headline says these are the closest picks.
 * Null if the reply made no search, or every search found nothing.
 */
export function picksIn(message: UIMessage): Picks | null {
  let picks: Picks | null = null;
  let emptyBefore = false;
  for (const call of toolCalls(message)) {
    const output = resultOf<SearchOutput>(call, "search_restaurants");
    if (!output) continue;
    const dishes = choosePicks(output);
    if (dishes.length === 0) {
      emptyBefore = true;
      continue;
    }
    const input = call.input as SearchInput;
    picks = {
      id: call.id,
      title: picksTitle(dishes.length, input, output),
      sub: picksSub(dishes.length, output, emptyBefore),
      chips: appliedChips(output.applied, input.min_spice),
      avoided: output.applied.allergens,
      diet: output.applied.diet,
      dishes,
    };
  }
  return picks;
}
