// The three dishes a search puts on screen. Genie (guards.ts) and the dish cards
// (components/chat/read/picks.ts) both use this one function on the same search result,
// so option 2 in Genie's words is always card 2. It imports nothing, so the browser can
// use it too.

export const MAX_OPTIONS = 3;

type Dish = {
  name: string;
  over_requested_budget_by?: number;
  exceeds_user_eta_limit?: boolean;
};
type Restaurant<D extends Dish> = { id: string; matching_dishes: D[] };

const breaksLimit = (dish: Dish) => (dish.over_requested_budget_by ?? 0) > 0 || dish.exceeds_user_eta_limit === true;

/** "Pav Bhaji (Combo)" and "Pav Bhaji (Regular)" are the same dish: "pav bhaji". */
const baseName = (dish: Dish) => dish.name.split(" (")[0].toLowerCase();

/**
 * Up to three dishes from a search. Dishes within the user's limits always come first.
 * Among those, a new dish from a new restaurant is preferred, then a new restaurant,
 * then a new dish, then anything, so the user gets a real choice. Ties keep the search's order.
 */
export function optionsOnScreen<D extends Dish, R extends Restaurant<D>>(restaurants: readonly R[]): { restaurant: R; dish: D }[] {
  const left = inTurns<D, R>(restaurants);
  const chosen: { restaurant: R; dish: D }[] = [];
  while (chosen.length < MAX_OPTIONS && left.length > 0) {
    const usedDishes = new Set(chosen.map((c) => baseName(c.dish)));
    const usedRestaurants = new Set(chosen.map((c) => c.restaurant.id));
    const cost = (c: { restaurant: R; dish: D }) =>
      (breaksLimit(c.dish) ? 4 : 0) + (usedRestaurants.has(c.restaurant.id) ? 2 : 0) + (usedDishes.has(baseName(c.dish)) ? 1 : 0);
    let best = 0;
    for (let i = 1; i < left.length; i += 1) if (cost(left[i]) < cost(left[best])) best = i;
    chosen.push(...left.splice(best, 1));
  }
  return chosen;
}

/** Every restaurant's first dish, then every second dish, and so on. */
function inTurns<D extends Dish, R extends Restaurant<D>>(restaurants: readonly R[]): { restaurant: R; dish: D }[] {
  const longest = Math.max(0, ...restaurants.map((r) => r.matching_dishes.length));
  const all: { restaurant: R; dish: D }[] = [];
  for (let i = 0; i < longest; i += 1) {
    for (const restaurant of restaurants) {
      const dish = restaurant.matching_dishes[i];
      if (dish) all.push({ restaurant, dish });
    }
  }
  return all;
}
