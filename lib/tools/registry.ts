// The tool list (plan 2.5), shared by the MCP server and Genie. It knows nothing
// about MCP: each tool is metadata, zod schemas and a handler that calls the domain.
// Adding a tool means adding one defineTool entry to TOOLS.

import type { z } from "zod";
import { safeErrorMessage } from "@/lib/db/safe-error";
import type { Ctx } from "@/lib/domain/context";
import { isDomainError } from "@/lib/domain/errors";
import { hasNul } from "@/lib/domain/plain-text";
import { addToCart, viewCart } from "@/lib/domain/cart";
import { placeOrder, previewOrder } from "@/lib/domain/checkout";
import { getMenu } from "@/lib/domain/menu";
import { cancelOrder, trackOrder } from "@/lib/domain/orders";
import { searchRestaurants } from "@/lib/domain/search";
import {
  addToCartInput,
  cancelOrderInput,
  cancelOrderOutput,
  cartOutput,
  getMenuInput,
  getMenuOutput,
  placeOrderInput,
  placeOrderOutput,
  previewOrderInput,
  previewOrderOutput,
  searchRestaurantsInput,
  searchRestaurantsOutput,
  trackOrderInput,
  trackOrderOutput,
  viewCartInput,
} from "./schemas";

/** The wire shape of every tool error (plan 2.5). */
export type ToolError = {
  error: { code: string; message: string; next_step: string; details: Record<string, unknown> };
};

export type ToolOutcome = { ok: true; data: Record<string, unknown> } | { ok: false; error: ToolError };

export type ToolAnnotations = {
  /** True if the tool never changes anything. */
  readOnlyHint: boolean;
  /** True if it may remove or overwrite data the user cares about. */
  destructiveHint?: boolean;
  /** True if calling it twice with the same input has no extra effect. */
  idempotentHint?: boolean;
  /** False: the tool talks only to our own database. */
  openWorldHint: false;
};

export type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodObject;
  outputSchema: z.ZodObject;
  annotations: ToolAnnotations;
  /** Validates the input, runs the handler and returns a result or an error. Never throws. */
  run(ctx: Ctx, input: unknown): Promise<ToolOutcome>;
};

function toolError(code: string, message: string, nextStep: string, details: Record<string, unknown> = {}): ToolOutcome {
  return { ok: false, error: { error: { code, message, next_step: nextStep, details } } };
}

/** "restaurant_id: Invalid string ...; limit: Too big ..." from a zod error. */
function describeIssues(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ");
}

/** Models often send null for an option they are not using, so null counts as "not given". */
function withoutNulls(input: unknown): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return input ?? {};
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== null));
}

function defineTool<I extends z.ZodObject, O extends z.ZodObject>(def: {
  name: string;
  title: string;
  description: string;
  inputSchema: I;
  outputSchema: O;
  annotations: ToolAnnotations;
  handler: (ctx: Ctx, input: z.output<I>) => Promise<z.input<O>>;
}): Tool {
  return {
    name: def.name,
    title: def.title,
    description: def.description,
    inputSchema: def.inputSchema,
    outputSchema: def.outputSchema,
    annotations: def.annotations,

    async run(ctx, input) {
      if (hasNul(input)) {
        return toolError("INVALID_INPUT", "Invalid arguments: text cannot contain the character U+0000.", "Fix the arguments and call again.");
      }
      // Unknown keys are dropped here; a missing input counts as {}.
      const parsed = def.inputSchema.safeParse(withoutNulls(input));
      if (!parsed.success) {
        return toolError("INVALID_INPUT", `Invalid arguments: ${describeIssues(parsed.error)}.`, "Fix the arguments and call again.");
      }
      try {
        const result = await def.handler(ctx, parsed.data);
        // Parsing drops any field the schema does not declare, so a client that
        // checks results against the published output schema never sees a surprise.
        return { ok: true, data: def.outputSchema.parse(result) };
      } catch (err) {
        if (isDomainError(err)) {
          return toolError(err.code, err.message, err.nextStep, err.details);
        }
        // A bug or an outage: log it (without database secrets) and say nothing specific.
        console.error(`Tool ${def.name} failed:`, safeErrorMessage(err));
        return toolError("INTERNAL", "Something went wrong on our side.", "Try again shortly; if it keeps failing, tell the user.");
      }
    },
  };
}

export const TOOLS: readonly Tool[] = [
  defineTool({
    name: "search_restaurants",
    title: "Search restaurants and dishes",
    description:
      "Find dishes and restaurants in the user's city that are open and safe for their diet and allergens. " +
      "Pass the user's food words as query, and any budget (max_total), time limit or extra allergen they stated. " +
      "If nothing matches, the result says why (funnel) and offers alternatives; tell the user plainly, never substitute silently.",
    inputSchema: searchRestaurantsInput,
    outputSchema: searchRestaurantsOutput,
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    handler: (ctx, input) => searchRestaurants(ctx, input),
  }),
  defineTool({
    name: "get_menu",
    title: "Get a restaurant's menu",
    description:
      "Show every dish of one restaurant, each marked allowed or blocked for this user with the reason, plus prices and " +
      "delivery time. Only dishes with allowed:true can be added to the cart.",
    inputSchema: getMenuInput,
    outputSchema: getMenuOutput,
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    handler: (ctx, input) => getMenu(ctx, input),
  }),
  defineTool({
    name: "add_to_cart",
    title: "Add a dish to the cart",
    description:
      "Add a dish by id, or with mode 'set' change its quantity (0 removes it). A cart holds one restaurant. " +
      "Refuses dishes that break the user's diet or allergens, and closed restaurants. Pass any allergen or stricter " +
      "diet the user stated; they are kept for this cart. Any change invalidates an earlier preview.",
    inputSchema: addToCartInput,
    outputSchema: cartOutput,
    // Not idempotent: 'add' twice adds twice. Destructive: replace_cart empties the cart and 'set' overwrites.
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    handler: (ctx, input) => addToCart(ctx, input),
  }),
  defineTool({
    name: "view_cart",
    title: "View the cart",
    description: "Show the cart: dishes, price breakdown, delivery time and any problem that would stop the order.",
    inputSchema: viewCartInput,
    outputSchema: cartOutput,
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    handler: (ctx) => viewCart(ctx),
  }),
  defineTool({
    name: "preview_order",
    title: "Preview the order",
    description:
      "Check the cart and return the full price breakdown, delivery address, time and a confirmation_id valid for " +
      "10 minutes. If the user stated a budget, pass max_total, with budget_mode 'strict' if they said max, strictly " +
      "or only have. If they stated an allergy or a stricter diet, also after the dishes were added, pass avoid_allergens " +
      "or diet: they are kept for this cart, and a dish that breaks them is refused. Show the preview to the user and wait for their yes; this does not place the order.",
    inputSchema: previewOrderInput,
    outputSchema: previewOrderOutput,
    // Writes a new confirmation each call. It may add an allergy or diet to the cart, but removes nothing.
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    handler: (ctx, input) => previewOrder(ctx, input),
  }),
  defineTool({
    name: "place_order",
    title: "Place the order",
    description:
      "Place the order from a preview. Only after the user has seen this preview and said yes. Pass only " +
      "confirmation_id. If it returns SECOND_CONFIRMATION_REQUIRED, ask the user to confirm the stated total again, and " +
      "only after a second explicit yes call again with confirm_total_inr. Cash on delivery.",
    inputSchema: placeOrderInput,
    outputSchema: placeOrderOutput,
    // Idempotent: a confirmation id makes at most one order; a repeat returns CONFIRMATION_ALREADY_USED.
    // Destructive: it empties the cart.
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    handler: (ctx, input) => placeOrder(ctx, input),
  }),
  defineTool({
    name: "track_order",
    title: "Track an order",
    description: "Show an order's status (PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED or CANCELLED) and timeline.",
    inputSchema: trackOrderInput,
    outputSchema: trackOrderOutput,
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    handler: (ctx, input) => trackOrder(ctx, input),
  }),
  defineTool({
    name: "cancel_order",
    title: "Cancel an order",
    description:
      "Cancel an order, only if the user asks to. Possible until the order reaches PREPARING; after that it is refused.",
    inputSchema: cancelOrderInput,
    outputSchema: cancelOrderOutput,
    // Idempotent: cancelling again changes nothing (ALREADY_CANCELLED).
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    handler: (ctx, input) => cancelOrder(ctx, input),
  }),
];

export function findTool(name: string): Tool | undefined {
  return TOOLS.find((tool) => tool.name === name);
}
