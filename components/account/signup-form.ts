// The sign-up form's values, its checks, and the request body it becomes (specs/auth.md 3).
// Pure, so it is tested in node.

import type { SignupInput } from "@/lib/client/api";
import {
  allergenList,
  checkDelivery,
  checkFood,
  checkLimits,
  checkName,
  errorCount,
  LIMITS,
  MESSAGES,
  numberText,
  type DeliveryValues,
  type Errors,
  type FoodValues,
  type LimitValues,
} from "./rules";

export type SignupValues = FoodValues & DeliveryValues & LimitValues & { name: string; email: string; password: string };

/** The fields that can be wrong, in form order (for focus and the error box). */
export const SIGNUP_FIELDS = ["diet", "otherAllergens", "city", "address", "budget", "eta", "name", "email", "password"] as const;
export type SignupField = (typeof SIGNUP_FIELDS)[number];

export function isSignupField(field: string): field is SignupField {
  return (SIGNUP_FIELDS as readonly string[]).includes(field);
}

/** Budget 2000 and time 30 are filled in; nothing else is chosen (specs/auth.md 4, Default). */
export const SIGNUP_DEFAULTS: SignupValues = {
  diet: "",
  allergens: [],
  otherAllergens: "",
  city: "",
  address: "",
  budget: "2000",
  eta: "30",
  noEtaLimit: false,
  name: "",
  email: "",
  password: "",
};

/** The same pattern the server uses (lib/domain/users.ts, parseEmail). */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function checkEmail(email: string): Errors<"email"> {
  const trimmed = email.trim();
  return trimmed.length > LIMITS.email || !EMAIL_PATTERN.test(trimmed) ? { email: MESSAGES.email } : {};
}

/** The server does not trim passwords, so neither do we. */
export function checkNewPassword(password: string): Errors<"password"> {
  if (password.length < LIMITS.passwordMin) return { password: MESSAGES.password };
  if (password.length > LIMITS.passwordMax) return { password: MESSAGES.passwordTooLong };
  return {};
}

export function checkSignup(values: SignupValues): Errors<SignupField> {
  return {
    ...checkFood(values),
    ...checkDelivery(values),
    ...checkLimits(values),
    ...checkName(values.name),
    ...checkEmail(values.email),
    ...checkNewPassword(values.password),
  };
}

export type SignupResult = { ok: true; body: SignupInput } | { ok: false; errors: Errors<SignupField> };

/** Reads the form: either the errors to show, or the body for POST /api/auth/signup. */
export function readSignup(values: SignupValues): SignupResult {
  const errors = checkSignup(values);
  // The two empty checks repeat what checkSignup found, so TypeScript knows diet and city are set.
  if (errorCount(errors) > 0 || values.diet === "" || values.city === "") return { ok: false, errors };
  return {
    ok: true,
    body: {
      email: values.email.trim(),
      password: values.password,
      name: values.name.trim(),
      diet: values.diet,
      allergens: allergenList(values),
      city: values.city,
      address_line: values.address.trim(),
      // The checks passed, so both are whole numbers in range.
      budget_inr: Number(numberText(values.budget)),
      eta_cap_minutes: values.noEtaLimit ? null : Number(numberText(values.eta)),
    },
  };
}
