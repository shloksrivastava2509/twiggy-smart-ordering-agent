// The log-in form's checks (specs/auth.md 5). Pure, so it is tested in node.
// Only an empty or malformed field is marked here. A wrong email or password is never
// pinned to one field, so the page does not reveal which one was wrong.

import { MESSAGES, type Errors } from "./rules";
import { checkEmail } from "./signup-form";

export type LoginValues = { email: string; password: string };

export const LOGIN_FIELDS = ["email", "password"] as const;
export type LoginField = (typeof LOGIN_FIELDS)[number];

export function checkLogin(values: LoginValues): Errors<LoginField> {
  return { ...checkEmail(values.email), ...(values.password === "" ? { password: MESSAGES.loginPassword } : {}) };
}
