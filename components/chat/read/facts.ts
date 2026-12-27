// What the chat already knows about dishes and restaurants, from earlier search, menu
// and cart results. The bill needs it: preview_order lists only names and prices.

import type { UIMessage } from "ai";
import { allergenWord } from "@/components/ui/labels";
import { allResults, type Applied, type CartOutput, type MenuOutput, type SearchOutput, toolCalls, resultOf } from "./tools";

/** `spice` and `jain` are null when only the tray named the dish: its results do not carry them. */
export type DishFacts = { vegType: string; jain: boolean | null; spice: number | null; allergens: string[] };

const VEG_WORD: Readonly<Record<string, string>> = { veg: "Veg", nonveg: "Non-veg", egg: "Egg" };

/** Dish facts by dish id. Later results replace earlier ones. */
export function dishFacts(messages: readonly UIMessage[]): Map<string, DishFacts> {
  const facts = new Map<string, DishFacts>();
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const call of toolCalls(message)) {
      const search = resultOf<SearchOutput>(call, "search_restaurants");
      const found = search?.restaurants.flatMap((r) => r.matching_dishes) ?? resultOf<MenuOutput>(call, "get_menu")?.dishes ?? [];
      for (const dish of found) {
        facts.set(dish.id, { vegType: dish.veg_type, jain: dish.jain_friendly, spice: dish.spice_level, allergens: dish.allergens });
      }
      const cart = resultOf<CartOutput>(call, "add_to_cart") ?? resultOf<CartOutput>(call, "view_cart");
      for (const item of cart?.items ?? []) {
        const known = facts.get(item.dish_id);
        facts.set(item.dish_id, { vegType: item.veg_type, jain: known?.jain ?? null, spice: known?.spice ?? null, allergens: item.allergens });
      }
    }
  }
  return facts;
}

/** "Veg · spice 3/5 · contains gluten, dairy", from what is known. */
export function factsLine(facts: DishFacts | undefined): string | null {
  if (!facts) return null;
  const parts = [VEG_WORD[facts.vegType] ?? facts.vegType];
  if (facts.spice !== null) parts.push(`spice ${facts.spice}/5`);
  parts.push(facts.allergens.length > 0 ? `contains ${facts.allergens.map(allergenWord).join(", ")}` : "no listed allergens");
  return parts.join(" · ");
}

/** A restaurant's cuisine, from any search, menu or cart result that named it. */
export function restaurantCuisine(messages: readonly UIMessage[], restaurantId: string): string | null {
  let cuisine: string | null = null;
  for (const search of allResults<SearchOutput>(messages, "search_restaurants")) {
    cuisine = search.restaurants.find((r) => r.id === restaurantId)?.cuisine ?? cuisine;
  }
  for (const menu of allResults<MenuOutput>(messages, "get_menu")) {
    if (menu.restaurant.id === restaurantId) cuisine = menu.restaurant.cuisine;
  }
  return cuisine;
}

/** The newest limits Genie applied in the chat (search, menu or cart), or null. */
export function latestApplied(messages: readonly UIMessage[]): Applied | null {
  let applied: Applied | null = null;
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const call of toolCalls(message)) {
      const result =
        resultOf<SearchOutput>(call, "search_restaurants") ??
        resultOf<MenuOutput>(call, "get_menu") ??
        resultOf<CartOutput>(call, "add_to_cart") ??
        resultOf<CartOutput>(call, "view_cart");
      if (result) applied = result.applied;
    }
  }
  return applied;
}
