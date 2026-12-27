// Typed access to the dataset files for unit tests (read-only).
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type RestaurantRow = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
};

export type DishRow = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
};

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(join(process.cwd(), "data", file), "utf8")) as T;
}

export const restaurants = readJson<RestaurantRow[]>("restaurants.json");
export const dishes = readJson<DishRow[]>("dishes.json");
export const restaurantById = new Map(restaurants.map((r) => [r.id, r]));
