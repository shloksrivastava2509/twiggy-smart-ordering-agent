import { describe, expect, it } from "vitest";
import { CITY_CENTRES, type City } from "@/lib/config";
import {
  cartEtaMinutes,
  chooseEtaTier,
  dishEtaMinutes,
  etaWarnings,
  haversineKm,
  travelMinutes,
} from "@/lib/domain/eta";
import { dishes, restaurantById, restaurants } from "./dataset";

describe("haversineKm", () => {
  it("is zero for the same point", () => {
    expect(haversineKm(CITY_CENTRES.Pune, CITY_CENTRES.Pune)).toBe(0);
  });

  it("one degree of latitude is about 111.2 km", () => {
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111.195, 2);
  });

  it("is symmetric", () => {
    const a = haversineKm(CITY_CENTRES.Mumbai, CITY_CENTRES.Pune);
    const b = haversineKm(CITY_CENTRES.Pune, CITY_CENTRES.Mumbai);
    expect(a).toBeCloseTo(b, 9);
    expect(a).toBeGreaterThan(110);
    expect(a).toBeLessThan(125);
  });
});

describe("travelMinutes = ceil(5 + 2.5 × km)", () => {
  it.each([
    [0, 5],
    [1, 8], // 7.5
    [2, 10], // exactly 10
    [2.01, 11], // 10.025 rounds up
    [4, 15],
    [12.1, 36], // 35.25
  ])("%f km → %i min", (km, minutes) => {
    expect(travelMinutes(km)).toBe(minutes);
  });
});

describe("dish and cart ETA", () => {
  it("dish ETA is prep + travel", () => {
    expect(dishEtaMinutes(10, 12)).toBe(22);
  });

  it("cart ETA is the slowest prep + travel (items cook in parallel)", () => {
    expect(cartEtaMinutes([10, 25, 15], 12)).toBe(37);
    expect(cartEtaMinutes([20], 8)).toBe(28);
  });

  it("an empty cart has no ETA", () => {
    expect(cartEtaMinutes([], 12)).toBeNull();
  });
});

describe("chooseEtaTier (30, then 40, then 50)", () => {
  it.each([
    [[30], 30],
    [[29, 60], 30],
    [[31], 40],
    [[40, 45], 40],
    [[41], 50],
    [[50], 50],
    [[51], null],
    [[], null],
  ])("%j → %s", (etas, tier) => {
    expect(chooseEtaTier(etas)).toBe(tier);
  });
});

describe("etaWarnings (warnings only, never a block)", () => {
  it("warns above 50 minutes, not at 50", () => {
    expect(etaWarnings(50)).toEqual([]);
    expect(etaWarnings(51)).toEqual(["ETA_OVER_50"]);
  });

  it("warns above the user's own limit, not at it", () => {
    expect(etaWarnings(30, 30)).toEqual([]);
    expect(etaWarnings(31, 30)).toEqual(["ETA_OVER_USER_LIMIT"]);
    expect(etaWarnings(55, 30)).toEqual(["ETA_OVER_50", "ETA_OVER_USER_LIMIT"]);
    expect(etaWarnings(35, null)).toEqual([]);
  });
});

describe("dataset evidence from plan 2.4 (user at the city centre)", () => {
  function travelFor(restaurantId: string): number {
    const r = restaurantById.get(restaurantId)!;
    return travelMinutes(haversineKm(CITY_CENTRES[r.city as City], r));
  }

  it("restaurant distances to their centre are 1.3–12.1 km", () => {
    const distances = restaurants.map((r) => haversineKm(CITY_CENTRES[r.city as City], r));
    expect(Math.min(...distances)).toBeGreaterThanOrEqual(1.25);
    expect(Math.max(...distances)).toBeLessThanOrEqual(12.15);
  });

  it("splits the 3,000 dishes into 444 / 1,163 / 944 / 449 by tier", () => {
    const counts = { upTo30: 0, upTo40: 0, upTo50: 0, over50: 0 };
    for (const dish of dishes) {
      const eta = dishEtaMinutes(dish.prep_minutes, travelFor(dish.restaurant_id));
      if (eta <= 30) counts.upTo30++;
      else if (eta <= 40) counts.upTo40++;
      else if (eta <= 50) counts.upTo50++;
      else counts.over50++;
    }
    expect(counts).toEqual({ upTo30: 444, upTo40: 1163, upTo50: 944, over50: 449 });
  });
});
