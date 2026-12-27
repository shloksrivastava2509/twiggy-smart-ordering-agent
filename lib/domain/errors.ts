// Error codes from docs/plan.md section 2.5. Every tool and route reports
// failures as a DomainError, so clients always get a code and a next step.

export const ERROR_CODES = [
  // Any tool
  "UNAUTHORIZED",
  "INVALID_INPUT",
  // get_menu, add_to_cart, preview_order
  "RESTAURANT_NOT_FOUND",
  "DISH_NOT_FOUND",
  "RESTAURANT_CLOSED",
  "OTHER_CITY",
  "DIET_CONFLICT",
  "ALLERGEN_CONFLICT",
  "UNVERIFIABLE_ALLERGEN_RISK",
  "CART_HAS_OTHER_RESTAURANT",
  "QUANTITY_LIMIT",
  "CART_EMPTY",
  "BUDGET_STRICT_EXCEEDED",
  "BUDGET_EXCEEDED",
  // place_order
  "CONFIRMATION_NOT_FOUND",
  "CONFIRMATION_EXPIRED",
  "CONFIRMATION_ALREADY_USED",
  "CART_CHANGED",
  "SECOND_CONFIRMATION_REQUIRED",
  "SECOND_CONFIRMATION_MISMATCH",
  // track_order, cancel_order
  "ORDER_NOT_FOUND",
  "NO_ORDERS",
  "ALREADY_CANCELLED",
  "CANNOT_CANCEL",
  // Accounts and auth (web routes and /api/eval/token)
  "EMAIL_TAKEN",
  "INVALID_CREDENTIALS",
  "RATE_LIMITED",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly nextStep: string;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, nextStep: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.nextStep = nextStep;
    this.details = details;
  }

  /** The wire shape from plan 2.5: {error:{code,message,next_step,details}}. */
  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        next_step: this.nextStep,
        details: this.details ?? {},
      },
    };
  }
}

export function isDomainError(value: unknown): value is DomainError {
  return value instanceof DomainError;
}
