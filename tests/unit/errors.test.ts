import { describe, expect, it } from "vitest";
import { DomainError, ERROR_CODES, isDomainError } from "@/lib/domain/errors";

describe("DomainError", () => {
  it("carries code, message, next step and details", () => {
    const error = new DomainError("ALLERGEN_CONFLICT", "Contains peanut (your profile allergen).", "Pick another dish.", {
      allergen: "peanut",
      source: "profile",
    });
    expect(error).toBeInstanceOf(Error);
    expect(isDomainError(error)).toBe(true);
    expect(error.name).toBe("DomainError");
    expect(error.code).toBe("ALLERGEN_CONFLICT");
    expect(error.message).toBe("Contains peanut (your profile allergen).");
    expect(error.nextStep).toBe("Pick another dish.");
    expect(error.details).toEqual({ allergen: "peanut", source: "profile" });
  });

  it("serialises to the plan 2.5 wire shape", () => {
    const error = new DomainError("CART_EMPTY", "Your cart is empty.", "Add a dish first.");
    expect(JSON.parse(JSON.stringify(error))).toEqual({
      error: { code: "CART_EMPTY", message: "Your cart is empty.", next_step: "Add a dish first.", details: {} },
    });
  });

  it("isDomainError is false for plain errors", () => {
    expect(isDomainError(new Error("x"))).toBe(false);
    expect(isDomainError({ code: "CART_EMPTY" })).toBe(false);
  });
});

describe("ERROR_CODES", () => {
  it("lists every code named in plan section 2.5, once", () => {
    const fromPlan = [
      "UNAUTHORIZED", "INVALID_INPUT", "RESTAURANT_NOT_FOUND", "DISH_NOT_FOUND", "RESTAURANT_CLOSED",
      "OTHER_CITY", "DIET_CONFLICT", "ALLERGEN_CONFLICT", "UNVERIFIABLE_ALLERGEN_RISK",
      "CART_HAS_OTHER_RESTAURANT", "QUANTITY_LIMIT", "CART_EMPTY", "BUDGET_STRICT_EXCEEDED", "BUDGET_EXCEEDED",
      "CONFIRMATION_NOT_FOUND", "CONFIRMATION_EXPIRED", "CONFIRMATION_ALREADY_USED", "CART_CHANGED",
      "SECOND_CONFIRMATION_REQUIRED", "SECOND_CONFIRMATION_MISMATCH", "ORDER_NOT_FOUND", "NO_ORDERS",
      "ALREADY_CANCELLED", "CANNOT_CANCEL",
    ];
    // Later tasks add codes (for example EMAIL_TAKEN), so this checks "at least these".
    expect(ERROR_CODES).toEqual(expect.arrayContaining(fromPlan));
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
  });
});
