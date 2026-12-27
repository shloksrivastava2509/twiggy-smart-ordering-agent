import { describe, expect, it } from "vitest";
import { CITIES } from "@/lib/config";
import { normalizeCity } from "@/lib/domain/city";
import { restaurants } from "./dataset";

describe("normalizeCity", () => {
  it.each([
    ["bangalore", "Bengaluru"],
    ["Bangalore", "Bengaluru"],
    ["BENGALURU", "Bengaluru"],
    [" Bombay ", "Mumbai"],
    ["mumbai", "Mumbai"],
    ["New Delhi", "Delhi"],
    ["new  delhi", "Delhi"],
    ["New-Delhi", "Delhi"],
    ["delhi", "Delhi"],
    ["Hyderabad", "Hyderabad"],
    ["Madras", "Chennai"],
    ["chennai", "Chennai"],
    ["Poona", "Pune"],
    ["pune", "Pune"],
  ])("%j → %s", (input, city) => {
    expect(normalizeCity(input)).toBe(city);
  });

  it("accepts every canonical city name", () => {
    for (const city of CITIES) expect(normalizeCity(city)).toBe(city);
  });

  it("returns null for anything else", () => {
    for (const bad of ["", "   ", "Kolkata", "Delhi NCR", "bengaluru2", "constructor", "toString", "__proto__"]) {
      expect(normalizeCity(bad)).toBeNull();
    }
    for (const bad of [null, undefined, 42, {}, ["Pune"]]) {
      expect(normalizeCity(bad)).toBeNull();
    }
  });

  it("knows every city in the dataset", () => {
    for (const r of restaurants) expect(normalizeCity(r.city)).toBe(r.city);
  });
});
