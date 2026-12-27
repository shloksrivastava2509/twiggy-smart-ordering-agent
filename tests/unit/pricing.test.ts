import { describe, expect, it } from "vitest";
import {
  gstFor,
  needsSecondConfirmation,
  priceBreakdown,
  secondConfirmationLimit,
  singleUnitTotal,
} from "@/lib/domain/pricing";
import { dishes } from "./dataset";

/** Reference rule written from the requirement: 5% of the food total, nearest rupee, .5 rounds up. */
function expectedGst(subtotal: number): number {
  const paise = subtotal * 5; // GST in hundredths of a rupee, exact
  const remainder = paise % 100;
  return (paise - remainder) / 100 + (remainder >= 50 ? 1 : 0);
}

describe("gstFor", () => {
  it.each([
    [0, 0],
    [9, 0], // 0.45
    [10, 1], // 0.50 rounds up
    [11, 1], // 0.55
    [29, 1], // 1.45
    [30, 2], // 1.50 rounds up
    [50, 3], // 2.50 rounds up
    [343, 17], // 17.15
    [1990, 100], // 99.50 rounds up
    [2000, 100],
  ])("GST on ₹%i is ₹%i", (subtotal, gst) => {
    expect(gstFor(subtotal)).toBe(gst);
  });

  it("matches the reference rule for every subtotal up to ₹100,000", () => {
    for (let subtotal = 0; subtotal <= 100_000; subtotal++) {
      if (gstFor(subtotal) !== expectedGst(subtotal)) {
        throw new Error(`GST mismatch at ${subtotal}`);
      }
    }
  });

  it("rejects fractional or negative amounts", () => {
    expect(() => gstFor(10.5)).toThrow(RangeError);
    expect(() => gstFor(-1)).toThrow(RangeError);
    expect(() => gstFor(Number.NaN)).toThrow(RangeError);
  });
});

describe("priceBreakdown", () => {
  it("is dishes + 5% GST + flat ₹30 delivery", () => {
    expect(
      priceBreakdown([
        { unitPrice: 343, quantity: 2 },
        { unitPrice: 120, quantity: 1 },
      ]),
    ).toEqual({ subtotal: 806, gst: 40, delivery_fee: 30, total: 876 }); // GST 40.30
  });

  it("rounds GST once on the subtotal, not per line", () => {
    // Two lines of ₹10: per-line rounding would give 1 + 1 = 2; the rule gives round(1.0) = 1.
    expect(
      priceBreakdown([
        { unitPrice: 10, quantity: 1 },
        { unitPrice: 10, quantity: 1 },
      ]).gst,
    ).toBe(1);
  });

  it("an empty cart is just the delivery fee", () => {
    expect(priceBreakdown([])).toEqual({ subtotal: 0, gst: 0, delivery_fee: 30, total: 30 });
  });

  it("rejects bad lines instead of guessing", () => {
    expect(() => priceBreakdown([{ unitPrice: 99.5, quantity: 1 }])).toThrow(RangeError);
    expect(() => priceBreakdown([{ unitPrice: 100, quantity: 0 }])).toThrow(RangeError);
    expect(() => priceBreakdown([{ unitPrice: 100, quantity: 1.5 }])).toThrow(RangeError);
    expect(() => priceBreakdown([{ unitPrice: -100, quantity: 1 }])).toThrow(RangeError);
  });
});

describe("singleUnitTotal", () => {
  it.each([
    [343, 390], // 343 + 17 + 30
    [10, 41], // 10 + 1 (0.5 up) + 30
    [90, 125], // 90 + 5 (4.5 up) + 30
    [100, 135],
  ])("₹%i dish costs ₹%i all-in", (price, total) => {
    expect(singleUnitTotal(price)).toBe(total);
  });

  it("equals a one-item breakdown for every price in the dataset", () => {
    for (const dish of dishes) {
      expect(singleUnitTotal(dish.price)).toBe(dish.price + expectedGst(dish.price) + 30);
    }
  });
});

describe("second confirmation limit = min(budget, ₹2,000)", () => {
  it.each([
    [500, 500],
    [2000, 2000],
    [5000, 2000],
    [1, 1],
  ])("budget ₹%i → limit ₹%i", (budget, limit) => {
    expect(secondConfirmationLimit(budget)).toBe(limit);
  });

  it("falls back to ₹2,000 for a missing or invalid budget", () => {
    for (const bad of [undefined, null, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(secondConfirmationLimit(bad)).toBe(2000);
    }
  });

  it("asks again only when the total is above the limit", () => {
    expect(needsSecondConfirmation(2000, 2000)).toBe(false);
    expect(needsSecondConfirmation(2001, 2000)).toBe(true);
    expect(needsSecondConfirmation(500, 500)).toBe(false);
    expect(needsSecondConfirmation(501, 500)).toBe(true);
    // Raising the budget never removes the ₹2,000 check.
    expect(needsSecondConfirmation(2001, 10_000)).toBe(true);
    expect(needsSecondConfirmation(2001, undefined)).toBe(true);
  });
});
