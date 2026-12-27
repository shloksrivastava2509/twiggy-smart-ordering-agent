// Price rules from docs/requirements.md section 4 and docs/plan.md section 2.4.
// All amounts are whole rupees, and only integer arithmetic is used.

import { DELIVERY_FEE_INR, GST_PERCENT, SECOND_CONFIRMATION_CAP_INR } from "@/lib/config";

export type PriceLine = { unitPrice: number; quantity: number };

export type PriceBreakdown = {
  subtotal: number;
  gst: number;
  delivery_fee: number;
  total: number;
};

function assertWholeRupees(value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${what} must be a whole, non-negative number of rupees, got ${value}`);
  }
}

/**
 * GST on food, rounded to the nearest rupee with .5 going up.
 * floor((s × 5 + 50) / 100) is round(s × 5 / 100) done in integers, so there is
 * no floating-point error to round the wrong way.
 */
export function gstFor(subtotal: number): number {
  assertWholeRupees(subtotal, "subtotal");
  return Math.floor((subtotal * GST_PERCENT + 50) / 100);
}

export function priceBreakdown(lines: readonly PriceLine[]): PriceBreakdown {
  let subtotal = 0;
  for (const line of lines) {
    assertWholeRupees(line.unitPrice, "unit price");
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) {
      throw new RangeError(`quantity must be a positive whole number, got ${line.quantity}`);
    }
    subtotal += line.unitPrice * line.quantity;
  }
  const gst = gstFor(subtotal);
  return { subtotal, gst, delivery_fee: DELIVERY_FEE_INR, total: subtotal + gst + DELIVERY_FEE_INR };
}

/** What one unit of a dish costs all-in; used to compare dishes against "under ₹X". */
export function singleUnitTotal(price: number): number {
  return priceBreakdown([{ unitPrice: price, quantity: 1 }]).total;
}

/**
 * The total above which place_order asks for a second confirmation:
 * min(budget, ₹2,000). A missing or invalid budget falls back to ₹2,000,
 * so the check can never be switched off by bad data.
 */
export function secondConfirmationLimit(budgetInr: number | null | undefined): number {
  const validBudget = typeof budgetInr === "number" && Number.isFinite(budgetInr) && budgetInr > 0;
  return validBudget ? Math.min(budgetInr, SECOND_CONFIRMATION_CAP_INR) : SECOND_CONFIRMATION_CAP_INR;
}

export function needsSecondConfirmation(total: number, budgetInr: number | null | undefined): boolean {
  return total > secondConfirmationLimit(budgetInr);
}
