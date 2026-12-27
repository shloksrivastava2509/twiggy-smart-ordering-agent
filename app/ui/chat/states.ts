// Every state of the chat screen (specs/chat.md 4 and 5) for /ui/chat. The messages come
// from the same builders as the tests, so each tool result has the server's real shape.

import type { ChatMessage, ChatProfile, WaitingMessage } from "@/components/chat/chat-types";
import { chatProblem, type ChatProblem } from "@/components/chat/read/problem";
import { AI_BUSY } from "@/components/voice/voice-copy";
import type { Cart, Order } from "@/lib/client/api";
import {
  assistant,
  cartOutput,
  dish,
  placeOutput,
  previewOutput,
  refusal,
  restaurant,
  running,
  say,
  searchOutput,
  tool,
  user,
  type Line,
} from "@/tests/unit/chat-fixtures";
import { LONG_REPLY, orderAt, trayOf, type MenuDish } from "./pretend";

/** The microphones the page can use (?mic=): "none" is what Firefox shows. */
export const MIC_CHOICES = { scripted: "Scripted", real: "This browser’s", none: "None" } as const;
export type MicChoice = keyof typeof MIC_CHOICES;

export type ChatState = {
  id: string;
  title: string;
  /** What to look at. */
  look: string;
  profile: ChatProfile;
  messages: ChatMessage[];
  cart: Cart;
  /** Every dish the tray can hold, for the cards and steppers. */
  menu: MenuDish[];
  order: Order | null;
  /** Genie is answering. */
  busy: boolean;
  placing: boolean;
  problem: ChatProblem | null;
  /** The browser is offline, and this message waits (or none yet). */
  offline: boolean;
  waiting: WaitingMessage | null;
  /** What Genie answers to a request for food. */
  picks: ChatMessage["parts"];
  /** The pretend server refuses to cancel: the kitchen has just started. */
  cancelRefused: boolean;
};

const PROFILE: ChatProfile = {
  id: "check",
  name: "Aarav Kumar",
  city: "Delhi",
  addressLine: "14 Hauz Khas Village, Delhi",
  diet: "veg",
  allergens: ["peanut"],
  budgetInr: 2000,
};

const DRAGON = { id: "R069", name: "Dragon Kitchen 69", city: "Delhi", cuisine: "Street Food", is_open: true };
const TADKA = { id: "R033", name: "Tadka Express 33", city: "Delhi", cuisine: "North Indian", is_open: true };
const LONG = { id: "R090", name: "Shri Venkateshwara Bhojanalaya and Family Restaurant", city: "Delhi", cuisine: "South Indian and North Indian", is_open: true };

const PAV: Line = { dish_id: "D1702", name: "Pav Bhaji (Regular)", quantity: 1, unit_price: 114 };
const PANI: Line = { dish_id: "D1709", name: "Pani Puri (Special)", quantity: 1, unit_price: 80 };
const CHOLE: Line = { dish_id: "D0801", name: "Chole Bhature (Regular)", quantity: 1, unit_price: 140 };
const RICE: Line = { dish_id: "D1711", name: "Schezwan Fried Rice", quantity: 1, unit_price: 184 };
const THALI: Line = { dish_id: "D1720", name: "Party Thali (Large)", quantity: 8, unit_price: 285 };
const SATAY: Line = { dish_id: "D1730", name: "Chicken Satay", quantity: 1, unit_price: 86 };
const LONG_DISH: Line = { dish_id: "D2201", name: "Hyderabadi Vegetable Dum Biryani with Mirchi ka Salan (Special)", quantity: 2, unit_price: 90 };

/** The tray's line for a dish. Every made-up dish is veg, except the satay. */
function item(line: Line): Cart["items"][number] {
  const made = cartOutput([line]).items[0];
  return line === SATAY ? { ...made, veg_type: "nonveg", allergens: ["peanut", "soy"] } : made;
}
const MENU: MenuDish[] = [
  ...[PAV, PANI, RICE, THALI, SATAY].map((line) => ({ restaurant: DRAGON, item: item(line) })),
  { restaurant: TADKA, item: item(CHOLE) },
  { restaurant: LONG, item: item(LONG_DISH) },
];

const EMPTY = cartOutput([]) as Cart; // parsed by the schema, which types its codes as plain strings
const tray = (lines: Line[], from = DRAGON): Cart => trayOf(EMPTY, from, lines.map(item));

/** What the screen makes of a refused request, read from the real answer's shape. */
const refusedRequest = (statusCode: number, error?: object) =>
  chatProblem(Object.assign(new Error(), { statusCode, responseBody: JSON.stringify({ error }) }));
const rateLimit = (message: string, seconds: number) => refusedRequest(429, { code: "RATE_LIMITED", message, details: { retry_after_seconds: seconds } });

const limits = { veg_only: true, min_spice: 3, max_total: 300 };
const spicyPicks = searchOutput([
  restaurant(DRAGON.id, DRAGON.name, [dish("D1702", "Pav Bhaji (Regular)", 150), dish("D1711", "Schezwan Fried Rice", 223, { spice_level: 4, allergens: ["soy"] })]),
  restaurant(TADKA.id, TADKA.name, [dish("D0801", "Chole Bhature (Regular)", 177, { allergens: ["gluten"], eta_minutes: 27 })], "North Indian"),
]);
const longPicks = searchOutput([
  restaurant(LONG.id, LONG.name, [dish("D2201", LONG_DISH.name, 125, { allergens: ["gluten", "dairy", "tree_nut", "soy", "mustard", "sesame"] })], LONG.cuisine),
  restaurant(DRAGON.id, DRAGON.name, [dish("D1702", "Pav Bhaji (Regular)", 150)]),
]);

export function chatStates(now: Date): ChatState[] {
  const minutes = (n: number) => new Date(now.getTime() + n * 60_000);
  const ask = (text: string, spoken = false): ChatMessage => ({ ...user(text), metadata: { at: minutes(-2).toISOString(), spoken } });
  const genie = (...parts: unknown[]) => assistant(...parts) as ChatMessage;
  const bill = (lines: Line[], id = "cnf_1", expiresAt = minutes(8)) => tool("preview_order", { max_total: 300 }, previewOutput(id, lines, { expiresAt }));
  const refusedCall = (name: string, code: string, details: object = {}) => {
    const { error } = refusal(code);
    const input = name === "place_order" ? { confirmation_id: "cnf_1" } : {};
    return tool(name, input, { error: { ...error, details } });
  };
  const order = (secondsAgo: number, cancelledAfter?: number): Order => {
    const placedAt = new Date(now.getTime() - secondsAgo * 1000);
    const cancelledAt = cancelledAfter === undefined ? null : new Date(placedAt.getTime() + cancelledAfter * 1000);
    return orderAt([PAV, PANI].map(item), DRAGON, placedAt, now, cancelledAt);
  };

  const picksReply = genie(tool("search_restaurants", limits, spicyPicks), say("Teen teekhe veg options mile, sab ₹300 ke andar. Kaunsa chahiye?"));
  const search = [ask("Kuch teekha veg khana hai, 300 ke andar"), picksReply];
  const add = tool("add_to_cart", { dish_id: "D1702", quantity: 1 }, cartOutput([PAV, PANI]));
  const billReply = genie(add, bill([PAV, PANI]), say("Pav Bhaji and Pani Puri come to ₹234 all-in. Shall I place it?"));
  const billChat = [...search, ask("Pav Bhaji and Pani Puri please"), billReply];
  const bigChat = [ask("Eight party thalis"), genie(bill([THALI]), say("₹2,424 all-in, above your ₹2,000 limit. Shall I place it?"))];
  const doubled = tray([{ ...PAV, quantity: 2 }, { ...PANI, quantity: 2 }]); // ₹437, over the ₹300 asked for
  const placed = genie(tool("place_order", {}, placeOutput("ord_7k2qx9m4tb", [PAV, PANI])), say("Done! Your food is on its way."));
  const placedChat = [...billChat, ask("yes, 234"), placed];

  /** A state: what differs from an idle chat with an empty tray. */
  const state = (id: string, title: string, look: string, changes: Partial<ChatState> = {}): ChatState => ({
    id,
    title,
    look,
    profile: PROFILE,
    messages: [],
    cart: EMPTY,
    menu: MENU,
    order: null,
    busy: false,
    placing: false,
    problem: null,
    offline: false,
    waiting: null,
    picks: picksReply.parts,
    cancelRefused: false,
    ...changes,
  });

  return [
    state("empty", "Empty", "The greeting, and a board that says to tap the lime mic. With no mic, nothing mentions talking."),
    state("thinking", "Thinking", "After 1.5 s, one row says Thinking….", { messages: [ask("Something spicy")], busy: true }),
    state("working", "Working", "One row done, one running with … as its time.", {
      messages: [ask("Something spicy"), genie(tool("search_restaurants", limits, spicyPicks), running("get_menu", { restaurant_id: "R069" }))],
      busy: true,
    }),
    state("picks", "Picks", "Three cards. Add one; the tray appears.", { messages: search }),
    state("other-restaurant", "Picks, tray from another restaurant", "Add Pav Bhaji: the card says why not, with Empty tray and add.", {
      messages: search,
      cart: tray([CHOLE], TADKA),
    }),
    state("no-match", "No match", "The trace shows where the dishes were lost; then other picks.", {
      messages: [
        ask("Jain momos"),
        genie(
          tool("search_restaurants", { query: "momos" }, searchOutput([], { funnel: { matched_query: 12, open: 9, diet_ok: 0, allergen_ok: 0, budget_ok: 0, eta_ok: 0, blocked_by: "diet_ok" } })),
          tool("search_restaurants", limits, spicyPicks),
          say("No Jain momos near you right now. These three fit you instead."),
        ),
      ],
    }),
    state("allergy", "Allergy block", "A red blocked row, then safe picks.", {
      messages: [
        ask("Add the satay"),
        genie(refusedCall("add_to_cart", "ALLERGEN_CONFLICT"), tool("search_restaurants", limits, spicyPicks), say("Satay contains peanut, so I left it out. These are safe for you.")),
      ],
    }),
    state("bill", "Bill, waiting for a yes", "Change a quantity and change it back: the bill stays out of date, also after a reload. Or press Yes.", {
      messages: billChat,
      cart: tray([PAV, PANI]),
    }),
    state("limit", "Bill above the limit", "The box above the checks. Yes asks for the amount.", { messages: bigChat, cart: tray([THALI]) }),
    state("second-ask", "Second yes asked for", "The button carries the amount.", {
      messages: [...bigChat, ask("yes, 2424"), genie(refusedCall("place_order", "SECOND_CONFIRMATION_REQUIRED"), say("This is above your limit. Please confirm ₹2,424."))],
      cart: tray([THALI]),
    }),
    state("placing", "Placing the order", "Placing order…, and nothing else can be pressed.", {
      messages: [...billChat, ask("yes, 234")],
      cart: tray([PAV, PANI]),
      busy: true,
      placing: true,
    }),
    state("out-of-date", "Bill out of date", "Dimmed, struck through, and Get a new bill. It is over ₹300, so the new bill is refused.", {
      messages: billChat,
      cart: doubled,
    }),
    state("details-changed", "Address changed after the bill", "The tray is as it was, so the bill says Your order details changed.", {
      messages: [...billChat, ask("yes, 234"), genie(refusedCall("place_order", "CART_CHANGED"), say("Your address changed after that bill. Shall I make a new one?"))],
      cart: tray([PAV, PANI]),
    }),
    state("peanut-bill", "A bill with a peanut dish", "Two ticks only, Under ₹300 and Within 30 min: the satay is not veg and lists peanut.", {
      messages: [
        ask("Pav Bhaji and the chicken satay"),
        genie(
          tool("search_restaurants", limits, searchOutput([
            restaurant(DRAGON.id, DRAGON.name, [dish("D1702", PAV.name, 150), dish(SATAY.dish_id, SATAY.name, 134, { veg_type: "nonveg", allergens: ["peanut", "soy"] })]),
          ])),
          bill([PAV, SATAY]),
          say("₹240 all-in. Shall I place it?"),
        ),
      ],
      cart: tray([PAV, SATAY]),
    }),
    state("bill-question", "A question after the bill", "A bare haan is now an ordinary message: no hold. The hint says yes, 234, and Yes still orders.", {
      messages: [...billChat, ask("How spicy is it?"), genie(say("Spice 3 of 5. Shall I look for something milder?"))],
      cart: tray([PAV, PANI]),
    }),
    state("expired", "Bill expired", "Says when, with Get a new bill.", {
      messages: [ask("Show me the bill"), genie(bill([PAV, PANI], "cnf_1", minutes(-1)), say("₹234 all-in. Shall I place it?"))],
      cart: tray([PAV, PANI]),
    }),
    state("refused", "Order refused by a rule", "The box says why, in our words.", {
      messages: [...billChat, ask("yes, 234"), genie(refusedCall("place_order", "RESTAURANT_CLOSED"), say("Dragon Kitchen 69 has just closed."))],
      cart: tray([PAV, PANI]),
    }),
    state("new-bill-refused", "New bill refused", "The reason stands in place of the button. Reduce the tray and the button comes back.", {
      messages: [...billChat, ask("Show me the bill"), genie(refusedCall("preview_order", "BUDGET_EXCEEDED", { total: 437, max_total: 300 }), say("That is ₹437, over your ₹300."))],
      cart: doubled,
    }),
    state("two-bills", "Two bills in one chat", "Only the newest bill is shown, with the only Yes.", {
      messages: [...billChat, ask("Only the Pav Bhaji"), genie(tool("add_to_cart", { dish_id: "D1709", quantity: 0, mode: "set" }, cartOutput([PAV])), bill([PAV], "cnf_2"), say("Then it is ₹150 all-in. Shall I place it?"))],
      cart: tray([PAV]),
    }),
    state("placed", "Order placed", "The bill says Ordered; the tracker counts down to the end of cancelling.", { messages: placedChat, order: order(5) }),
    state("cancel-refused", "Cancel refused", "Cancel it: the kitchen started in between, so the closed line appears.", { messages: placedChat, order: order(5), cancelRefused: true }),
    state("preparing", "Preparing", "Cancelling is closed, with the time.", { messages: placedChat, order: order(90) }),
    state("on-the-way", "On the way", "Four bars done; the last time starts with ~.", { messages: placedChat, order: order(140) }),
    state("delivered", "Delivered", "Every bar done.", { messages: placedChat, order: order(400) }),
    state("cancelled", "Cancelled", "The word in red, the steps grey, nothing to pay.", { messages: placedChat, order: order(60, 30) }),
    state("found-order", "Order found on load", "A new tab: the tracker sits under the greeting.", { order: order(30) }),
    state("ai-busy", "Genie’s AI is busy", "The words in red, and Try again.", {
      messages: [ask("Something spicy")],
      problem: { kind: "retry", text: AI_BUSY },
    }),
    state("rate-limited", "Rate limited", "The words in red, and Try again.", { messages: [ask("Something spicy")], problem: refusedRequest(429) }),
    state("minute-limit", "Too many messages in a minute", "The server’s own words, and Try again.", {
      messages: [ask("Something spicy")],
      problem: rateLimit("That was a lot of messages at once. Please give Genie a minute.", 40),
    }),
    state("day-limit", "Too many messages today", "The server’s own words, and no Try again.", {
      messages: [ask("Something spicy")],
      problem: rateLimit("You have reached today's limit of 200 messages to Genie.", 30_000),
    }),
    state("too-long", "Chat too long", "New chat in place of Try again. It asks first, because the bill goes; the unsent words return to the box.", {
      messages: [...billChat, ask("Make it less spicy")],
      cart: tray([PAV, PANI]),
      problem: refusedRequest(400, { code: "INVALID_INPUT", message: "The chat is too long." }),
    }),
    state("no-retry", "Failed after the tray changed", "No Try again: that would lose what Genie did.", {
      messages: [ask("Add the Pav Bhaji"), genie(tool("add_to_cart", { dish_id: "D1702", quantity: 1 }, cartOutput([PAV])))],
      cart: tray([PAV]),
      problem: chatProblem(new TypeError("Failed to fetch")),
    }),
    state("no-retry-order", "Failed while placing the order", "No Try again: it says to ask where the order is.", {
      messages: [...billChat, ask("yes, 234"), genie(running("place_order", { confirmation_id: "cnf_1" }))],
      cart: tray([PAV, PANI]),
      problem: chatProblem(new TypeError("Failed to fetch")),
    }),
    state("offline", "Offline", "The message waits, with Cancel. Nothing else can be sent until it is gone. Clear The browser is offline in Check to send it.", {
      messages: search,
      offline: true,
      waiting: { text: "Number 2 please", spoken: false },
    }),
    state("long", "Long names", "Everything wraps, except the address in the header.", {
      profile: { ...PROFILE, addressLine: "Flat 1204, Tower C, Shree Siddhivinayak Heights, Nehru Place Extension, New Delhi 110019" },
      messages: [ask("Biryani"), genie(tool("search_restaurants", { query: "vegetable dum biryani with salan" }, longPicks), say("Two that fit you."))],
      cart: tray([LONG_DISH], LONG),
    }),
    state("full-tray", "Twenty of one dish", "Plus says at most 20.", { messages: search, cart: tray([{ ...PAV, quantity: 20 }]) }),
    state("long-reply", "Very long reply", "No truncation.", { messages: [ask("Tell me about pav bhaji"), genie(say(LONG_REPLY))] }),
    state("spoken", "Spoken, in Hindi", "The mic and Spoken under the bubble; Devanagari in both.", {
      messages: [ask("कुछ तीखा वेज खाना है", true), genie(tool("search_restaurants", limits, spicyPicks), say("तीन तीखे वेज विकल्प मिले। कौन सा चाहिए?"))],
    }),
  ];
}
