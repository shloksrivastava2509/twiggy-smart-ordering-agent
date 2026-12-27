// Code checks around Genie's tools (docs/plan.md section 2.8). The model chooses
// which tool to call; these checks decide whether the call may run. They do not
// trust the model or the chat history the client sends: they use only the latest
// user message, ids the server created, and the database.
//
// One TurnState exists per request ("turn"). Every tool call in the request,
// including parallel calls in one step, shares it. Each check that must hold for
// parallel calls is decided before the first `await`, so two calls cannot both
// pass it.
//
// place_order runs only if all of these hold (each refusal is GENIE_WAIT_FOR_USER):
// (d) no other place_order was called in this request;
// (a) no preview_order was called in this request, so a preview and its order can
//     never happen in one turn;
// (c) place_order has not already been refused for this id with
//     SECOND_CONFIRMATION_REQUIRED in this request, so the second yes must come in
//     a later turn;
// (b) the latest user message is a plain yes with the amount ("yes, 2150") where the
//     amount is that preview's total, or a bare yes (isAffirmative) right after
//     Genie's message that showed this preview or asked for its second confirmation.
//     A bare yes to any other question ("something milder?") is not a yes to the order;
// and the id is the user's newest preview, the one they were last shown, so a yes
//     never places an older preview.
// (e) Every call gets the session limits (allergies, diet, budget, time) added.
//     place_order has no such fields, so an allergy or diet is saved on the cart
//     first, and place_order's own check of the cart then uses it.
// (f) The amount of a second confirmation is passed on only if an earlier message of
//     Genie asked for it. Without it place_order asks (again), so a first yes that is
//     sent twice, after a failed reply, never counts as two.
//
// The earlier messages of Genie come from the client and could be forged. They are
// used only to refuse: whatever they say, the database checks still apply.

import type { UIMessage } from "ai";
import { rememberChatLimits } from "@/lib/domain/cart";
import type { Ctx } from "@/lib/domain/context";
import { isDiet, stricterDiet } from "@/lib/domain/diet";
import type { Tool, ToolOutcome } from "@/lib/tools/registry";
import { amountsInYes, isAffirmative } from "./affirm";
import { CONFIRM_QUESTION, type ReplyLanguage } from "./language";
import { optionsOnScreen } from "./options";
import type { SessionLimits } from "./session";

// amountsInYes moved to affirm.ts so the browser can use it; re-exported for existing callers.
export { amountsInYes } from "./affirm";

export const WAIT_FOR_USER = "GENIE_WAIT_FOR_USER";

/** The confirmation ids Genie has asked the user about, read from the chat. */
export type AskedIds = {
  /** Shown, or asked about a second time, in Genie's message just before the user's latest one. */
  justBefore: ReadonlySet<string>;
  /** Refused by place_order until a second confirmation, in any earlier message. */
  secondTime: ReadonlySet<string>;
};

const NOTHING_ASKED: AskedIds = { justBefore: new Set(), secondTime: new Set() };

/** place_order refusals after which Genie asks the user to confirm the amount. */
const SECOND_ASK_CODES = new Set(["SECOND_CONFIRMATION_REQUIRED", "SECOND_CONFIRMATION_MISMATCH"]);

export type TurnState = {
  /** The text of the last message, which the route has checked is the user's. */
  latestUserText: string;
  /** The language Genie replies in, for the fixed phrases in refusals. */
  language: ReplyLanguage;
  limits: SessionLimits;
  asked: AskedIds;
  /**
   * (a) Set when a preview_order call starts in this request. A flag, not just the
   * set of created ids below, because a parallel place_order may run before the
   * preview has returned its id.
   */
  previewCalled: boolean;
  /** (a) Ids preview_order created in this request, named in the refusal. */
  createdIds: Set<string>;
  /** (c) Ids refused with SECOND_CONFIRMATION_REQUIRED in this request. */
  secondAskedIds: Set<string>;
  /** (d) Set when a place_order call passes the checks and starts. */
  placeCalled: boolean;
};

export function createTurnState(
  latestUserText: string,
  limits: SessionLimits,
  language: ReplyLanguage = "English",
  asked: AskedIds = NOTHING_ASKED,
): TurnState {
  return {
    latestUserText,
    language,
    limits,
    asked,
    previewCalled: false,
    createdIds: new Set(),
    secondAskedIds: new Set(),
    placeCalled: false,
  };
}

/** The ids in one of Genie's messages: previews it showed, and orders it asked to confirm a second time. */
function idsIn(message: UIMessage | undefined): { shown: string[]; secondAsked: string[] } {
  const shown: string[] = [];
  const secondAsked: string[] = [];
  if (message?.role !== "assistant") return { shown, secondAsked };
  for (const part of message.parts) {
    if (!("state" in part) || part.state !== "output-available") continue;
    const input = part.input as { confirmation_id?: unknown } | null | undefined;
    const output = part.output as { confirmation_id?: unknown; error?: { code?: unknown } } | null | undefined;
    if (part.type === "tool-preview_order" && typeof output?.confirmation_id === "string") shown.push(output.confirmation_id);
    if (part.type === "tool-place_order" && typeof input?.confirmation_id === "string" && SECOND_ASK_CODES.has(String(output?.error?.code))) {
      secondAsked.push(input.confirmation_id);
    }
  }
  return { shown, secondAsked };
}

/** Reads the chat, whose last message is the user's latest one. */
export function askedInChat(chat: readonly UIMessage[]): AskedIds {
  const before = idsIn(chat.at(-2));
  return {
    justBefore: new Set([...before.shown, ...before.secondAsked]),
    secondTime: new Set(chat.flatMap((message) => idsIn(message).secondAsked)),
  };
}

/** What the model receives from a tool: its data, or the error object. */
export type ToolReply = Record<string, unknown>;

function waitForUser(
  state: TurnState,
  message: string,
  details: Record<string, unknown> = {},
  firstStep = "Show the user the order and ask",
): ToolReply {
  return {
    error: {
      code: WAIT_FOR_USER,
      message,
      next_step: `Do not call place_order again in this turn. ${firstStep}: "${CONFIRM_QUESTION[state.language]}". Then stop and wait for their reply.`,
      details,
    },
  };
}

function reply(outcome: ToolOutcome): ToolReply {
  return outcome.ok ? outcome.data : outcome.error;
}

// ---- (e) Session limits ----

type Input = Record<string, unknown>;

function isPlainObject(value: unknown): value is Input {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isMissing = (value: unknown) => value === undefined || value === null;

/**
 * Adds the session limits to a tool's input, for the fields that tool accepts.
 * Allergies are added to the model's list; a diet is made stricter, never looser;
 * a strict budget stays strict and is never raised; a flexible budget and the time
 * fill in only when the model left them out (the user may change them, and
 * budget-parse cannot read every way of saying an amount).
 */
export function withSessionLimits(tool: Tool, input: unknown, limits: SessionLimits): unknown {
  if (!isPlainObject(input) && !isMissing(input)) return input; // the tool rejects it
  const out: Input = { ...(isPlainObject(input) ? input : {}) };
  const accepts = (field: string) => Object.hasOwn(tool.inputSchema.shape, field);

  if (accepts("avoid_allergens") && limits.allergens.length > 0) {
    const given = Array.isArray(out.avoid_allergens) ? out.avoid_allergens : [];
    if (Array.isArray(out.avoid_allergens) || isMissing(out.avoid_allergens)) {
      out.avoid_allergens = [...new Set([...given, ...limits.allergens])];
    }
  }
  if (accepts("diet") && limits.diet) {
    out.diet = isDiet(out.diet) ? stricterDiet(out.diet, limits.diet) : limits.diet;
  }
  if (accepts("max_total") && limits.budget) {
    const { maxTotal, mode } = limits.budget;
    const given = out.max_total;
    if (isMissing(given)) out.max_total = maxTotal;
    else if (mode === "strict" && typeof given === "number") out.max_total = Math.min(given, maxTotal);
    if (accepts("budget_mode") && (mode === "strict" || isMissing(given))) out.budget_mode = mode;
  }
  if (accepts("max_eta_minutes") && limits.maxEtaMinutes !== null && isMissing(out.max_eta_minutes)) {
    out.max_eta_minutes = limits.maxEtaMinutes;
  }
  return out;
}

// ---- place_order ----

/** The user's newest preview, the one they were shown last, with its total. */
async function newestConfirmation(ctx: Ctx): Promise<{ id: string; total: number } | null> {
  const [row] = await ctx.db.query<{ id: string; total: number }>(
    `SELECT id, total FROM confirmations WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
    [ctx.userId],
  );
  return row ?? null;
}

/** The checks that need no database. Returns a refusal, or null if the call may go on. */
function placeRefusal(state: TurnState, id: string): ToolReply | null {
  if (state.placeCalled) {
    return waitForUser(state, "place_order was already called in this turn. Only one order attempt is allowed per user message.");
  }
  if (state.previewCalled) {
    return waitForUser(
      state,
      "A preview was made in this turn, so the user has not seen it yet. An order can only be placed in a later turn, after the user says yes to it.",
      { created_this_turn: [...state.createdIds] },
    );
  }
  if (state.secondAskedIds.has(id)) {
    return waitForUser(
      state,
      "This order needs a second confirmation of the amount, and it must come from the user in their next message.",
      { confirmation_id: id },
    );
  }
  const bareYes = isAffirmative(state.latestUserText);
  if (!bareYes && amountsInYes(state.latestUserText) === null) {
    return waitForUser(
      state,
      "The user's latest message is not a plain yes to the order, so nothing was placed. If they asked for a change, make it and show a new preview.",
    );
  }
  if (bareYes && !state.asked.justBefore.has(id)) {
    return waitForUser(
      state,
      "The user's yes answers your last message, which did not show this order, so nothing was placed.",
      { confirmation_id: id },
      "If the user wants to order, call preview_order again, show the new preview and ask",
    );
  }
  return null;
}

async function placeOrder(tool: Tool, ctx: Ctx, input: unknown, state: TurnState): Promise<ToolReply> {
  const id = isPlainObject(input) ? input.confirmation_id : undefined;
  if (!isPlainObject(input) || typeof id !== "string") return reply(await tool.run(ctx, input)); // the tool reports the bad input

  const refusal = placeRefusal(state, id);
  if (refusal) return refusal;
  state.placeCalled = true; // before any await, so a parallel call sees it

  const newest = await newestConfirmation(ctx);
  if (newest?.id !== id) {
    return waitForUser(
      state,
      "That is not the preview the user was shown last, so their yes does not apply to it. Nothing was placed.",
      { newest_confirmation_id: newest?.id ?? null },
    );
  }
  // A number in the yes must be this order's total; any other number means it is not a yes to this order.
  const amounts = amountsInYes(state.latestUserText) ?? [];
  if (amounts.some((amount) => amount !== newest.total)) {
    return waitForUser(
      state,
      `The amount in the user's message is not this order's total of ₹${newest.total}, so nothing was placed. Ask them to confirm ₹${newest.total}.`,
      { total: newest.total, amounts_in_message: amounts },
    );
  }

  // (e) An allergy or diet stated since the preview: saved here, checked by place_order.
  const { allergens, diet } = state.limits;
  if (allergens.length > 0 || diet) await rememberChatLimits(ctx, { avoid_allergens: allergens, diet });

  const placeInput = { ...input };
  if (!state.asked.secondTime.has(id)) delete placeInput.confirm_total_inr; // (f)

  const outcome = await tool.run(ctx, placeInput);
  if (!outcome.ok && outcome.error.error.code === "SECOND_CONFIRMATION_REQUIRED") state.secondAskedIds.add(id);
  return reply(outcome);
}

// ---- preview_order ----

async function previewOrder(tool: Tool, ctx: Ctx, input: unknown, state: TurnState): Promise<ToolReply> {
  state.previewCalled = true; // before any await, so a parallel place_order sees it
  const outcome = await tool.run(ctx, withSessionLimits(tool, input, state.limits));
  if (outcome.ok && typeof outcome.data.confirmation_id === "string") state.createdIds.add(outcome.data.confirmation_id);
  return reply(outcome);
}

// ---- search_restaurants ----

type FoundDish = { id: string; name: string; single_unit_total: number; eta_minutes: number };
type FoundRestaurant = { id: string; name: string; matching_dishes: FoundDish[] };

/** Tells the model which dishes the app shows as numbered cards, so its words match the screen. */
async function search(tool: Tool, ctx: Ctx, input: unknown, state: TurnState): Promise<ToolReply> {
  const outcome = await tool.run(ctx, withSessionLimits(tool, input, state.limits));
  if (!outcome.ok) return reply(outcome);
  const options = optionsOnScreen<FoundDish, FoundRestaurant>(outcome.data.restaurants as FoundRestaurant[]).map(({ restaurant, dish }, i) => ({
    number: i + 1,
    dish_id: dish.id,
    name: dish.name,
    restaurant: restaurant.name,
    single_unit_total: dish.single_unit_total,
    eta_minutes: dish.eta_minutes,
  }));
  return { options_on_screen: options, ...outcome.data };
}

/** Runs one tool call through the checks above. Never throws for a refusal. */
export function runGuarded(tool: Tool, ctx: Ctx, input: unknown, state: TurnState): Promise<ToolReply> {
  if (tool.name === "place_order") return placeOrder(tool, ctx, input, state);
  if (tool.name === "preview_order") return previewOrder(tool, ctx, input, state);
  if (tool.name === "search_restaurants") return search(tool, ctx, input, state);
  return tool.run(ctx, withSessionLimits(tool, input, state.limits)).then(reply);
}
