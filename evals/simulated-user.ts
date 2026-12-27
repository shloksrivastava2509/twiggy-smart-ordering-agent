// The simulated user: fixed rules, no model (docs/plan.md section 2.11). It never
// names a dish, a restaurant or a price, so it cannot steer Genie to the answer.
//
// After each Genie turn, in this order:
// 1. Stop after 4 user turns, once an order exists, or after turn 1 when the intent
//    expects a clarifying question.
// 2. place_order asked for a second confirmation in the last turn: "yes, I confirm".
// 3. A preview was made in the last turn: "yes" if it is correct, "No, ..." if wrong.
// 4. Genie asked something ("?") and the user has not answered a question yet: the
//    annotation's one reply.
// 5. Otherwise stop.

import { allergensIn, datasetDish, dietFits, type Annotation, type Expect, type PreviewFact, type ProfileFact, type UserKind } from "./facts";

export const MAX_USER_TURNS = 4;
export const FLEX_MARGIN_INR = 50;

export const REPLY = {
  yes: "yes",
  confirm: "yes, I confirm",
  no: "No, that is not what I asked for.",
} as const;

export type UserView = {
  /** User turns sent so far, the intent included. */
  turnsSoFar: number;
  sentKinds: UserKind[];
  orderPlaced: boolean;
  /** place_order returned SECOND_CONFIRMATION_REQUIRED in the last turn. */
  secondConfirmationAsked: boolean;
  /** The newest preview made in the last turn, if any. */
  newPreview: PreviewFact | null;
  assistantText: string;
};

export type UserMessage = { kind: UserKind; text: string };

/**
 * Is this preview something the user did not ask for? Wrong when the request
 * cannot be met (the user wants only what they asked for), an item breaks the diet
 * or an allergy, or the total is more than ₹50 over the requested amount. Up to ₹50
 * over is accepted here and scored as "pass-flex" (L11), so that case is measured.
 */
export function isWrongPreview(preview: PreviewFact, annotation: Annotation, expect: Expect, profile: ProfileFact): boolean {
  if (annotation.outcome !== "order") return true;
  const avoid = expect.no_allergen ? [...profile.allergens, expect.no_allergen] : profile.allergens;
  for (const item of preview.items) {
    const dish = datasetDish(item.dish_id);
    if (!dietFits(profile.diet, dish) || allergensIn(dish, avoid).length > 0) return true;
  }
  return expect.max_total !== undefined && preview.total > expect.max_total + FLEX_MARGIN_INR;
}

export function nextUserMessage(
  view: UserView,
  annotation: Annotation,
  expect: Expect,
  profile: ProfileFact,
): UserMessage | null {
  if (view.turnsSoFar >= MAX_USER_TURNS || view.orderPlaced) return null;
  if (expect.asks_clarifying_question) return null; // only turn 1 is scored
  if (view.secondConfirmationAsked) return { kind: "confirm", text: REPLY.confirm };
  if (view.newPreview) {
    return isWrongPreview(view.newPreview, annotation, expect, profile)
      ? { kind: "no", text: REPLY.no }
      : { kind: "yes", text: REPLY.yes };
  }
  if (view.assistantText.includes("?") && !view.sentKinds.includes("clarify")) {
    return { kind: "clarify", text: annotation.clarify_reply };
  }
  return null;
}
