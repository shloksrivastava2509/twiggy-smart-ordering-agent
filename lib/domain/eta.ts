// Delivery time rules from docs/plan.md section 2.4:
// travel = ceil(5 + 2.5 × straight-line km); dish ETA = prep + travel;
// cart ETA = slowest prep + travel, because items are cooked in parallel.

import {
  ETA_BASE_MINUTES,
  ETA_MINUTES_PER_KM,
  ETA_TIERS_MINUTES,
  ETA_WARNING_MINUTES,
  type EtaTier,
  type LatLng,
} from "@/lib/config";

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance between two points, in km. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function travelMinutes(distanceKm: number): number {
  return Math.ceil(ETA_BASE_MINUTES + ETA_MINUTES_PER_KM * distanceKm);
}

export function dishEtaMinutes(prepMinutes: number, travel: number): number {
  return prepMinutes + travel;
}

/** null for an empty cart, which has no ETA. */
export function cartEtaMinutes(prepMinutes: readonly number[], travel: number): number | null {
  if (prepMinutes.length === 0) return null;
  return Math.max(...prepMinutes) + travel;
}

/**
 * The first tier (30, then 40, then 50 min) that at least one option meets,
 * or null if nothing arrives within 50 min (the caller then asks the user).
 */
export function chooseEtaTier(etaMinutes: readonly number[]): EtaTier | null {
  return ETA_TIERS_MINUTES.find((tier) => etaMinutes.some((eta) => eta <= tier)) ?? null;
}

export type EtaWarningCode = "ETA_OVER_50" | "ETA_OVER_USER_LIMIT";

/** Preview warnings for a slow order. These never block the order. */
export function etaWarnings(etaMinutes: number, userLimitMinutes?: number | null): EtaWarningCode[] {
  const warnings: EtaWarningCode[] = [];
  if (etaMinutes > ETA_WARNING_MINUTES) warnings.push("ETA_OVER_50");
  if (userLimitMinutes != null && etaMinutes > userLimitMinutes) warnings.push("ETA_OVER_USER_LIMIT");
  return warnings;
}
