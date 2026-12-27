import { readFileSync } from "node:fs";
import type { Db } from "./client";

function readDataset(file: string): unknown[] {
  const rows: unknown = JSON.parse(readFileSync(new URL(`../../data/${file}`, import.meta.url), "utf8"));
  if (!Array.isArray(rows)) throw new Error(`data/${file} is not a JSON array`);
  return rows;
}

// Each table is loaded in one statement: the whole file goes in as a single jsonb
// parameter and jsonb_to_recordset turns it back into rows (JSON arrays become text[]).
// The column list doubles as a check on the file: a missing field becomes null and
// fails NOT NULL, and a wrong type fails the cast.
// ON CONFLICT DO NOTHING makes a second run insert nothing and change nothing.
const insertRestaurants = `
  WITH inserted AS (
    INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
    SELECT id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band
    FROM jsonb_to_recordset($1::jsonb) AS r(
      id text, name text, city text, cuisine text, description text,
      lat double precision, lng double precision, rating double precision,
      open_hours text, is_open boolean, price_band smallint)
    ON CONFLICT (id) DO NOTHING
    RETURNING 1
  )
  SELECT count(*) AS n FROM inserted`;

const insertDishes = `
  WITH inserted AS (
    INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating)
    SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating
    FROM jsonb_to_recordset($1::jsonb) AS d(
      id text, restaurant_id text, name text, veg_type text, jain_friendly boolean,
      spice_level smallint, allergens text[], price integer, prep_minutes integer,
      rating double precision)
    ON CONFLICT (id) DO NOTHING
    RETURNING 1
  )
  SELECT count(*) AS n FROM inserted`;

export type SeedResult = { restaurantsInserted: number; dishesInserted: number };

/** Loads data/restaurants.json and data/dishes.json in one transaction. Safe to run again. */
export async function seedDataset(db: Db): Promise<SeedResult> {
  const restaurants = JSON.stringify(readDataset("restaurants.json"));
  const dishes = JSON.stringify(readDataset("dishes.json"));

  return db.tx(async (q) => {
    const [r] = await q.query<{ n: number }>(insertRestaurants, [restaurants]);
    const [d] = await q.query<{ n: number }>(insertDishes, [dishes]);
    return { restaurantsInserted: r.n, dishesInserted: d.n };
  });
}
