// What went wrong when an account request failed, in the terms the screens need. Each screen
// picks its own words from the spec; the server's next_step is never shown (it is written for
// an AI). Pure, so it is tested in node.

import { ApiError } from "@/lib/client/fetch";
import type { ProfileField } from "./profile-form";
import { MESSAGES } from "./rules";
import type { SignupField } from "./signup-form";

export type AccountField = SignupField | ProfileField;

export type Failure =
  /** The server refused one field (400). `message` goes under it. */
  | { kind: "field"; field: AccountField; message: string }
  | { kind: "emailTaken" }
  | { kind: "wrongPassword" }
  | { kind: "loggedOut" }
  /** The browser is offline, so the request never left. */
  | { kind: "offline" }
  /** Online, but no answer came (server unreachable or too slow): the request may or may not have arrived. */
  | { kind: "noAnswer" }
  /** The screen cancelled the request itself (it unmounted, or started a newer one): show nothing. */
  | { kind: "aborted" }
  /** Anything else: a 500, or an answer we did not expect. */
  | { kind: "server" };

/**
 * The server's INVALID_INPUT messages start with the field's API name
 * ("budget must be a whole number from 1 to 100000."), so the first word names the field.
 */
const FIELD_BY_FIRST_WORD: Readonly<Record<string, AccountField>> = {
  diet: "diet",
  allergens: "otherAllergens",
  city: "city",
  address_line: "address",
  budget: "budget",
  eta_cap_minutes: "eta",
  name: "name",
  email: "email",
  password: "password",
  food_notes: "foodNotes",
};

/** The form field a server message is about, or null if it names none. */
export function fieldOfServerMessage(message: string): AccountField | null {
  const firstWord = message.split(" ")[0];
  return Object.hasOwn(FIELD_BY_FIRST_WORD, firstWord) ? FIELD_BY_FIRST_WORD[firstWord] : null;
}

/** The field's own words (rules.ts), or the server's if it has none: those name the field as the API does. */
function fieldMessage(field: AccountField, serverMessage: string): string {
  return (MESSAGES as Partial<Record<AccountField, string>>)[field] ?? serverMessage;
}

/** `online` is navigator.onLine, passed in so this stays testable. */
export function describeFailure(error: unknown, online: boolean): Failure {
  if (!(error instanceof ApiError)) return { kind: "server" };
  switch (error.code) {
    case "INVALID_INPUT": {
      const field = fieldOfServerMessage(error.message);
      return field ? { kind: "field", field, message: fieldMessage(field, error.message) } : { kind: "server" };
    }
    case "EMAIL_TAKEN":
      return { kind: "emailTaken" };
    case "INVALID_CREDENTIALS":
      return { kind: "wrongPassword" };
    case "UNAUTHORIZED":
      return { kind: "loggedOut" };
    case "NETWORK":
      return online ? { kind: "noAnswer" } : { kind: "offline" };
    case "ABORTED":
      return { kind: "aborted" };
    default:
      return { kind: "server" };
  }
}
