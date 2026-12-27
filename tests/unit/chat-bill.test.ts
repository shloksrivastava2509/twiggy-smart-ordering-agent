// The bill and the order to track (components/chat/read/bill.ts, order.ts, results.ts).
import { describe, expect, it } from "vitest";
import {
  canSayYes,
  currentBill,
  isYesTo,
  limitNotice,
  noteTrayChange,
  previewDeadline,
  yesCanPlace,
  yesMessage,
  type CartLines,
} from "@/components/chat/read/bill";
import { factsLine, dishFacts } from "@/components/chat/read/facts";
import { isFinal, orderInMessages } from "@/components/chat/read/order";
import { newChatQuestion, unansweredWords } from "@/components/chat/read/new-chat";
import { insteadOfRetry } from "@/components/chat/read/problem";
import { boardReplyId, conversationRows, replyResults } from "@/components/chat/read/results";
import { trayState } from "@/components/chat/read/cart";
import type { Order } from "@/lib/client/api";
import { readSavedChat, writeSavedChat } from "@/components/chat/saved-chat";
import {
  PANI,
  PAV,
  assistant,
  cancelOutput,
  cartOutput,
  dish,
  placeOutput,
  previewOutput,
  refusal,
  restaurant,
  running,
  say,
  searchOutput,
  threw,
  tool,
  trackOutput,
  user,
  type Line,
} from "./chat-fixtures";

const BEFORE_EXPIRY = Date.parse("2026-12-24T10:05:00.000Z");
const AFTER_EXPIRY = Date.parse("2026-12-24T10:11:00.000Z");
const cartOf = (lines: Line[]): CartLines => lines.map((l) => ({ dish_id: l.dish_id, quantity: l.quantity }));

const search = assistant(
  tool("search_restaurants", {}, searchOutput([restaurant("R069", "Dragon Kitchen 69", [dish("D1702", "Pav Bhaji (Regular)", 114)])])),
);
const previewReply = assistant(tool("preview_order", {}, previewOutput("cnf_1", [PAV, PANI])), say("₹234 all-in. Place it?"));

describe("currentBill", () => {
  it("is null with no preview, or only a refused one", () => {
    expect(currentBill([user("hi")], null, BEFORE_EXPIRY)).toBeNull();
    expect(currentBill([assistant(tool("preview_order", {}, refusal("CART_EMPTY")))], null, BEFORE_EXPIRY)).toBeNull();
  });

  it("waits for the user's yes", () => {
    const bill = currentBill([search, previewReply], cartOf([PAV, PANI]), BEFORE_EXPIRY);
    expect(bill).toMatchObject({ state: "waiting", total: 234, replyId: previewReply.id, cuisine: "Street Food" });
    expect(bill?.paymentMethod).toBe("COD");
    expect(yesMessage(bill!)).toBe("yes, 234"); // always with the amount: the server takes that at any time
  });

  it("shows what it knows about each dish", () => {
    const bill = currentBill([search, previewReply], null, BEFORE_EXPIRY);
    expect(bill?.items[0].facts).toBe("Veg · spice 3/5 · contains gluten, dairy");
    expect(bill?.items[1].facts).toBeNull();
  });

  it("checks the bill against what the search applied", () => {
    const added = assistant(tool("add_to_cart", { dish_id: PANI.dish_id }, cartOutput([PAV, PANI]))); // it says what each dish holds
    const bill = currentBill([search, added, previewReply], null, BEFORE_EXPIRY);
    expect(bill?.checks).toEqual([
      { bold: "Veg only", rest: ", both dishes" },
      { bold: "No peanut", rest: " in listed allergens" },
      { bold: "Under ₹300", rest: ", ₹66 to spare" },
      { bold: "Within 30 min", rest: ", about 24" },
    ]);
  });

  it("is out of date when the tray no longer matches", () => {
    const changed = cartOf([{ ...PAV, quantity: 2 }, PANI]);
    expect(currentBill([previewReply], changed, BEFORE_EXPIRY)?.state).toBe("out-of-date");
    expect(currentBill([previewReply], cartOf([PAV]), BEFORE_EXPIRY)?.state).toBe("out-of-date");
  });

  it("is out of date when the server says the cart changed", () => {
    const refused = assistant(tool("place_order", { confirmation_id: "cnf_1" }, refusal("CART_CHANGED")));
    expect(currentBill([previewReply, user("yes"), refused], null, BEFORE_EXPIRY)?.state).toBe("out-of-date");
  });

  it("says which: the tray changed, or something else in the order, such as the address", () => {
    const chat = [previewReply, user("yes, 234"), assistant(tool("place_order", { confirmation_id: "cnf_1" }, refusal("CART_CHANGED")))];
    const notice = (cart: CartLines | null, changes: string[] = []) => currentBill(chat, cart, BEFORE_EXPIRY, changes)?.notice;
    const details = "Your order details changed, so this bill is out of date.";
    const theTray = "The tray changed, so this bill is out of date.";
    expect(notice(cartOf([PAV, PANI]))).toBe(details);
    expect(notice(null)).toBe(details); // the tray is not known yet
    expect(notice(cartOf([PAV]))).toBe(theTray);
    expect(notice(cartOf([PAV, PANI]), [...noteTrayChange([], chat, false)])).toBe(theTray); // changed and changed back
  });

  it("expires after its time", () => {
    expect(currentBill([previewReply], cartOf([PAV, PANI]), AFTER_EXPIRY)?.state).toBe("expired");
  });

  it("asks for the amount above the limit, and the yes then carries it", () => {
    const big: Line = { dish_id: "D0901", name: "Party Thali (Large)", quantity: 8, unit_price: 270 };
    const reply = assistant(tool("preview_order", {}, previewOutput("cnf_2", [big])));
    const first = currentBill([reply], null, BEFORE_EXPIRY)!;
    expect(first.needsSecondConfirmation).toBe(true);
    expect(limitNotice(first)).toBe("Above your ₹2,000 limit by ₹298. After your yes, Genie asks you to confirm the amount.");
    expect(yesMessage(first)).toBe("yes, 2298");

    const asked = assistant(tool("place_order", { confirmation_id: "cnf_2" }, refusal("SECOND_CONFIRMATION_REQUIRED")));
    const second = currentBill([reply, user("yes"), asked], null, BEFORE_EXPIRY)!;
    expect(second.state).toBe("second-ask");
    expect(limitNotice(second)).toBe("Above your ₹2,000 limit. Confirm the exact amount to place it.");
    expect(yesMessage(second)).toBe("yes, 2298");
    expect(second.justAsked).toBe(true);
  });

  it("has no limit notice within the limit", () => {
    expect(limitNotice(currentBill([previewReply], null, BEFORE_EXPIRY)!)).toBeNull();
  });

  it("ignores a guard that waited for the user", () => {
    const waited = assistant(tool("place_order", {}, refusal("GENIE_WAIT_FOR_USER")));
    expect(currentBill([previewReply, user("ok?"), waited], null, BEFORE_EXPIRY)?.state).toBe("waiting");
  });

  it("is placed once an order comes back, whatever the tray says", () => {
    const placed = assistant(tool("place_order", {}, placeOutput("ord_ab12", [PAV, PANI])));
    const bill = currentBill([previewReply, user("yes"), placed], [], BEFORE_EXPIRY);
    expect(bill).toMatchObject({ state: "placed", orderId: "ord_ab12" });
  });

  it("stays placed when the reply after placing failed with no text", () => {
    const placedNoText = assistant(tool("place_order", {}, placeOutput("ord_ab12", [PAV, PANI])));
    expect(currentBill([previewReply, user("yes"), placedNoText], [], AFTER_EXPIRY)?.state).toBe("placed");
  });

  it("is refused for other rules, and a new preview starts again", () => {
    const refused = assistant(tool("place_order", {}, refusal("RESTAURANT_CLOSED")));
    expect(currentBill([previewReply, user("yes"), refused], null, BEFORE_EXPIRY)).toMatchObject({
      state: "refused",
      notice: "Restaurant closed. It is not taking orders now.",
    });
    const again = assistant(tool("preview_order", {}, previewOutput("cnf_3", [PAV])));
    expect(currentBill([previewReply, user("yes"), refused, again], cartOf([PAV]), BEFORE_EXPIRY)).toMatchObject({
      state: "waiting",
      confirmationId: "cnf_3",
    });
  });
});

// The server cancels a bill on any change to the tray, even one undone later (CART_CHANGED).
describe("a bill after the tray changed", () => {
  const sameTray = cartOf([PAV, PANI]);
  const asked = user("show me the bill");
  const chat = [asked, previewReply];
  /** The bill's state with the tray back to the bill's own dishes. */
  const stateOf = (messages: Parameters<typeof currentBill>[0], changes: readonly string[]) =>
    currentBill(messages, sameTray, BEFORE_EXPIRY, changes)?.state;

  it("stays out of date after a change on the screen, even one undone", () => {
    const changed = noteTrayChange([], chat, false);
    const undone = noteTrayChange(changed, chat, false);
    expect(stateOf(chat, [])).toBe("waiting");
    expect(stateOf(chat, undone)).toBe("out-of-date");
    expect(undone).toBe(changed); // the same bill is remembered once
  });

  it("stays out of date after a reload", () => {
    const items = new Map<string, string>();
    const storage = { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) };
    writeSavedChat(storage, "user-1", { messages: chat, trayChanges: noteTrayChange([], chat, false) });
    const saved = readSavedChat(storage, "user-1")!;
    expect(stateOf(saved.messages, saved.trayChanges)).toBe("out-of-date");
  });

  it("stays out of date once a change made in another tab was seen", () => {
    const seen = currentBill(chat, cartOf([PAV]), BEFORE_EXPIRY)!;
    expect(seen).toMatchObject({ state: "out-of-date", trayChanged: false }); // ChatView then notes the change
    const changes = noteTrayChange([], chat, false);
    const whileLoading = currentBill(chat, null, BEFORE_EXPIRY, changes)!;
    expect(whileLoading).toMatchObject({ state: "out-of-date", trayChanged: true });
    expect(stateOf(chat, changes)).toBe("out-of-date"); // changed back in the other tab
  });

  it("stays out of date after Genie changed the tray, even back again", () => {
    const more = assistant(tool("add_to_cart", { dish_id: PAV.dish_id, quantity: 2, mode: "set" }, cartOutput([{ ...PAV, quantity: 2 }, PANI])));
    const back = assistant(tool("add_to_cart", { dish_id: PAV.dish_id, quantity: 1, mode: "set" }, cartOutput([PAV, PANI])));
    expect(stateOf([...chat, user("two"), more, user("one"), back], [])).toBe("out-of-date");
  });

  it("is not cancelled by a refused change or by looking at the tray", () => {
    const refused = assistant(tool("add_to_cart", { dish_id: "D1" }, refusal("ALLERGEN_CONFLICT")));
    const looked = assistant(tool("view_cart", {}, cartOutput([PAV, PANI])));
    expect(stateOf([...chat, user("add"), refused, user("tray?"), looked], [])).toBe("waiting");
  });

  it("is not offered again when the second yes was asked for before the change", () => {
    const secondAsk = [...chat, user("yes"), assistant(tool("place_order", {}, refusal("SECOND_CONFIRMATION_REQUIRED")))];
    expect(stateOf(secondAsk, [])).toBe("second-ask");
    expect(stateOf(secondAsk, noteTrayChange([], secondAsk, false))).toBe("out-of-date");
  });

  it("covers a bill made while the change was going on", () => {
    // The change starts while Genie is answering: his bill may have been made before it.
    const changes = noteTrayChange([], [asked], true);
    expect(stateOf(chat, changes)).toBe("out-of-date");
    // The next turn's bill is a new one.
    const next = assistant(tool("preview_order", {}, previewOutput("cnf_9", [PAV, PANI])));
    expect(stateOf([...chat, user("show me the bill"), next], changes)).toBe("waiting");
  });

  it("gives way to a new bill", () => {
    const again = assistant(tool("preview_order", {}, previewOutput("cnf_8", [PAV, PANI])));
    expect(stateOf([...chat, user("show me the bill"), again], noteTrayChange([], chat, false))).toBe("waiting");
  });

  it("leaves an order that was placed alone, but its tray is a new one", () => {
    const placed = [...chat, user("yes"), assistant(tool("place_order", {}, placeOutput("ord_1", [PAV, PANI])))];
    expect(trayState(currentBill(placed, null, BEFORE_EXPIRY))).toBe("ordered");
    const added = currentBill(placed, cartOf([PAV]), BEFORE_EXPIRY, noteTrayChange([], placed, false));
    expect(added?.state).toBe("placed");
    expect(trayState(added)).toBe("not-ordered");
  });

  it("remembers nothing before the first bill", () => {
    expect(noteTrayChange([], [user("hi"), search], false)).toEqual([]);
  });
});

describe("a newer bill that was refused", () => {
  const overBudget = { error: { ...refusal("BUDGET_EXCEEDED").error, details: { total: 416, max_total: 300 } } };
  const refusedReply = assistant(tool("preview_order", {}, overBudget), say("That is over your limit."));
  const chat = [previewReply, user("show me the bill"), refusedReply];
  const changes = noteTrayChange([], [previewReply], false);

  it("says why, on the bill that is still shown", () => {
    expect(currentBill(chat, null, BEFORE_EXPIRY, changes)).toMatchObject({
      state: "new-bill-refused",
      confirmationId: "cnf_1",
      notice: "₹416 is over your ₹300 limit. Reduce the tray, or tell Genie a new limit.",
    });
  });

  it("says it without the amounts if the server sent none", () => {
    const strict = assistant(tool("preview_order", {}, refusal("BUDGET_STRICT_EXCEEDED")));
    expect(currentBill([previewReply, user("bill"), strict], null, BEFORE_EXPIRY)?.notice).toBe(
      "The total is over your limit. Reduce the tray, or tell Genie a new limit.",
    );
  });

  it.each([
    ["CART_EMPTY", "No bill: the tray is empty. Add a dish first."],
    ["ALLERGEN_CONFLICT", "Blocked: one of your allergies. Genie will not order a dish that lists it."],
    ["UNVERIFIABLE_ALLERGEN_RISK", "Blocked: an allergy we can't check. The menu does not say whether it is in this dish."],
    ["DIET_CONFLICT", "Blocked: not in your diet. Genie will not order it."],
    ["OTHER_CITY", "Restaurant in another city. Genie orders from your city only."],
    ["RESTAURANT_CLOSED", "Restaurant closed. It is not taking orders now."],
  ])("%s", (code, notice) => {
    const reply = assistant(tool("preview_order", {}, refusal(code)));
    expect(currentBill([previewReply, user("bill"), reply], null, BEFORE_EXPIRY)).toMatchObject({ state: "new-bill-refused", notice });
  });

  it("leaves the bill as it was when the call itself was wrong", () => {
    const wrong = assistant(tool("preview_order", {}, refusal("INVALID_INPUT")));
    expect(currentBill([previewReply, user("bill"), wrong], null, BEFORE_EXPIRY)?.state).toBe("waiting");
  });

  it("never offers the old bill again when Genie waits for the user", () => {
    const waited = assistant(tool("place_order", {}, refusal("GENIE_WAIT_FOR_USER")));
    const bill = currentBill([...chat, user("ok?"), waited], null, BEFORE_EXPIRY, changes)!;
    expect(bill.state).toBe("new-bill-refused");
    expect(bill.notice).toContain("₹416");
  });

  it("offers a new bill once the tray changes", () => {
    const reduced = noteTrayChange(changes, chat, false);
    expect(currentBill(chat, null, BEFORE_EXPIRY, reduced)).toMatchObject({
      state: "out-of-date",
      notice: "The tray changed, so this bill is out of date.",
    });
  });
});

describe("the Yes button", () => {
  it("is offered in two states only, and every other state says something instead", () => {
    const bills = [
      currentBill([previewReply], cartOf([PAV, PANI]), BEFORE_EXPIRY)!,
      currentBill([previewReply, user("yes"), assistant(tool("place_order", {}, refusal("SECOND_CONFIRMATION_REQUIRED")))], null, BEFORE_EXPIRY)!,
      currentBill([previewReply], cartOf([PAV]), BEFORE_EXPIRY)!,
      currentBill([previewReply], null, AFTER_EXPIRY)!,
      currentBill([previewReply, assistant(tool("place_order", {}, refusal("RESTAURANT_CLOSED")))], null, BEFORE_EXPIRY)!,
      currentBill([previewReply, assistant(tool("preview_order", {}, refusal("CART_EMPTY")))], null, BEFORE_EXPIRY)!,
    ];
    expect(bills.map((b) => [b.state, canSayYes(b), b.notice !== null])).toEqual([
      ["waiting", true, false],
      ["second-ask", true, false],
      ["out-of-date", false, true],
      ["expired", false, true],
      ["refused", false, true],
      ["new-bill-refused", false, true],
    ]);
  });

  it("belongs to the newest bill: an earlier reply shows no bill", () => {
    const newer = assistant(tool("preview_order", {}, previewOutput("cnf_2", [PAV])));
    const chat = [user("bill"), previewReply, user("just the pav bhaji"), newer];
    const bill = currentBill(chat, null, BEFORE_EXPIRY);
    expect(chat.filter((m) => replyResults(m, bill, null).bill)).toEqual([newer]);
  });
});

describe("a spoken yes", () => {
  const bill = currentBill([previewReply], cartOf([PAV, PANI]), BEFORE_EXPIRY)!; // ₹234, waiting
  const above = { ...bill, total: 2424, needsSecondConfirmation: true };
  const outOfDate = { ...bill, state: "out-of-date" as const };

  it("does what the button does only if it is a yes and the bill has the button", () => {
    expect(isYesTo(bill, "haan")).toBe(true);
    expect(isYesTo(bill, "yes 234")).toBe(true);
    expect(isYesTo(bill, "yes 999")).toBe(false);
    expect(isYesTo(bill, "haan aur ek naan")).toBe(false);
    expect(isYesTo(outOfDate, "haan")).toBe(false);
  });

  it("after another answer from Genie, only a yes with the amount is one", () => {
    const later = currentBill([previewReply, user("how spicy?"), assistant(say("Mild. Something hotter?"))], null, BEFORE_EXPIRY)!;
    expect(isYesTo(later, "haan")).toBe(false);
    expect(isYesTo(later, "yes, 234")).toBe(true);
  });

  it("can place the order, except when the bill is out of date or the amount must be asked for first", () => {
    expect(yesCanPlace(bill)).toBe(true);
    expect(yesCanPlace(outOfDate)).toBe(false);
    expect(yesCanPlace(above)).toBe(false);
    expect(yesCanPlace({ ...above, state: "second-ask" })).toBe(true);
  });
});

describe("an allergy told after the bill", () => {
  const later = (allergens: string[]) => {
    const none = searchOutput([]);
    return assistant(tool("search_restaurants", {}, { ...none, applied: { ...none.applied, allergens } }));
  };

  it("takes the Yes away when a dish on the bill lists it", () => {
    const bill = currentBill([search, previewReply, later(["dairy"])], null, BEFORE_EXPIRY)!; // Pav Bhaji lists dairy
    expect(bill.state).toBe("new-bill-refused");
    expect(canSayYes(bill)).toBe(false);
    expect(bill.notice).toBeTruthy();
    expect(trayState(bill)).toBe("not-ordered");
  });

  it("leaves the bill alone when no dish lists it", () => {
    expect(currentBill([search, previewReply, later(["soy"])], null, BEFORE_EXPIRY)!.state).toBe("waiting");
  });
});

describe("the ticks on the bill", () => {
  /** The bold words of the ticks, for a bill whose dishes the search described like this. */
  function ticks(pav: object, pani: object, diet: "veg" | "jain" | "eggetarian" = "veg", allergens = ["peanut"]) {
    const found = searchOutput([restaurant("R069", "Dragon Kitchen 69", [dish(PAV.dish_id, PAV.name, 114, pav), dish(PANI.dish_id, PANI.name, 80, pani)])]);
    const chat = [assistant(tool("search_restaurants", {}, { ...found, applied: { ...found.applied, diet, allergens } })), previewReply];
    return currentBill(chat, null, BEFORE_EXPIRY)!.checks.map((check) => check.bold);
  }
  const numbers = ["Under ₹300", "Within 30 min"];

  it("ticks a limit that every dish meets", () => {
    expect(ticks({}, {})).toEqual(["Veg only", "No peanut", ...numbers]);
  });

  it("does not tick No peanut on a bill with a peanut dish", () => {
    expect(ticks({}, { allergens: ["peanut"] })).toEqual(["Veg only", ...numbers]);
  });

  it("ticks only the allergens that no dish lists", () => {
    expect(ticks({}, { allergens: ["peanut"] }, "veg", ["peanut", "soy"])).toEqual(["Veg only", "No soy", ...numbers]);
  });

  it("does not tick a diet that one dish breaks", () => {
    expect(ticks({}, { veg_type: "egg" })).toEqual(["No peanut", ...numbers]);
    expect(ticks({}, { veg_type: "nonveg" }, "eggetarian")).toEqual(["No peanut", ...numbers]);
    expect(ticks({}, { veg_type: "egg" }, "eggetarian")[0]).toBe("No meat");
    expect(ticks({ jain_friendly: true }, {}, "jain")).toEqual(["No peanut", ...numbers]);
    expect(ticks({ jain_friendly: true }, { jain_friendly: true }, "jain")[0]).toBe("Jain");
  });

  it("does not tick what it cannot know: a dish the chat never described", () => {
    const onlyPav = searchOutput([restaurant("R069", "Dragon Kitchen 69", [dish(PAV.dish_id, PAV.name, 114)])]);
    const bill = currentBill([assistant(tool("search_restaurants", {}, onlyPav)), previewReply], null, BEFORE_EXPIRY)!;
    expect(bill.checks.map((check) => check.bold)).toEqual(numbers);
  });
});

describe("New chat", () => {
  const bill = currentBill([previewReply], null, BEFORE_EXPIRY)!;
  const order = trackOutput("ord_1", "PREPARING") as unknown as Order;

  it("asks nothing when nothing would be missed", () => {
    expect(newChatQuestion(null, null)).toBeNull();
    expect(newChatQuestion({ ...bill, state: "placed" }, order)).toBeNull(); // the order stays on the screen
  });

  it("asks before a bill or a finished order goes", () => {
    expect(newChatQuestion(bill, order)).toContain("takes the bill off");
    expect(newChatQuestion(null, { ...order, status: "DELIVERED" })).toContain("the finished order");
  });

  it("gives back only words that Genie never answered", () => {
    expect(unansweredWords([user("hi"), search, user("make it two")])).toBe("make it two");
    expect(unansweredWords([user("hi"), search])).toBe("");
    expect(unansweredWords([])).toBe("");
  });
});

describe("dish facts", () => {
  it("prefers later results and keeps the spice from a search", () => {
    const facts = dishFacts([search]);
    expect(factsLine(facts.get("D1702"))).toBe("Veg · spice 3/5 · contains gluten, dairy");
    expect(factsLine(undefined)).toBeNull();
  });
});

describe("orderInMessages", () => {
  it("is the newest placed, tracked or cancelled order", () => {
    const placed = assistant(tool("place_order", {}, placeOutput("ord_1", [PAV])));
    const tracked = assistant(tool("track_order", {}, trackOutput("ord_2", "PREPARING")));
    const cancelled = assistant(tool("cancel_order", { order_id: "ord_3" }, cancelOutput("ord_3")));
    expect(orderInMessages([placed])).toEqual({ orderId: "ord_1", replyId: placed.id });
    expect(orderInMessages([placed, tracked])?.orderId).toBe("ord_2");
    expect(orderInMessages([placed, tracked, cancelled])?.orderId).toBe("ord_3");
  });

  it("skips refusals", () => {
    const placed = assistant(tool("place_order", {}, placeOutput("ord_1", [PAV])));
    const refused = assistant(tool("cancel_order", { order_id: "ord_1" }, refusal("CANNOT_CANCEL")));
    expect(orderInMessages([placed, refused])).toEqual({ orderId: "ord_1", replyId: placed.id });
  });

  it("knows which statuses are final", () => {
    expect(isFinal("DELIVERED")).toBe(true);
    expect(isFinal("CANCELLED")).toBe(true);
    expect(isFinal("OUT_FOR_DELIVERY")).toBe(false);
  });
});

describe("boardReplyId", () => {
  it("is the newest reply with picks, the bill or the order", () => {
    const chat = [user("spicy"), search, user("order"), previewReply, user("thanks"), assistant(say("Enjoy!"))];
    const bill = currentBill(chat, null, BEFORE_EXPIRY);
    expect(boardReplyId(chat, bill, null)).toBe(previewReply.id);
    expect(boardReplyId(chat.slice(0, 2), null, null)).toBe(search.id);
    expect(boardReplyId([user("hi"), assistant(say("Namaste"))], null, null)).toBeNull();
  });
});

describe("previewDeadline", () => {
  it("is the newest preview's expiry", () => {
    expect(previewDeadline([user("hi")])).toBeNull();
    expect(previewDeadline([previewReply])).toBe("2026-12-24T10:10:00.000Z");
  });
});

describe("conversationRows", () => {
  it("pairs each reply with the message it answers", () => {
    const u1 = user("spicy");
    const rows = conversationRows([u1, search], false);
    expect(rows.map((r) => [r.kind, r.key])).toEqual([
      ["user", u1.id],
      ["genie", `reply-${u1.id}`],
    ]);
  });

  it("keeps the same key for a reply before and after it arrives", () => {
    const u1 = user("order it");
    const waiting = conversationRows([u1], true);
    const done = conversationRows([u1, previewReply], false);
    expect(waiting.at(-1)).toMatchObject({ kind: "genie", key: `reply-${u1.id}`, message: null });
    expect(done.at(-1)?.key).toBe(waiting.at(-1)?.key);
  });

  it("has no waiting reply when nothing is pending", () => {
    expect(conversationRows([user("hi")], false)).toHaveLength(1);
  });
});

describe("insteadOfRetry", () => {
  const add = (state: typeof running | typeof threw) => assistant(state("add_to_cart", { dish_id: "D1702" }));

  it("is null, so Try again is offered, when nothing can have changed", () => {
    expect(insteadOfRetry(null)).toBeNull();
    expect(insteadOfRetry(user("hi"))).toBeNull();
    expect(insteadOfRetry(search)).toBeNull();
    expect(insteadOfRetry(assistant(running("search_restaurants")))).toBeNull();
    expect(insteadOfRetry(assistant(tool("add_to_cart", {}, refusal("ALLERGEN_CONFLICT"))))).toBeNull();
    expect(insteadOfRetry(assistant(tool("cancel_order", {}, refusal("CANNOT_CANCEL"))))).toBeNull();
  });

  it("never offers it after a place_order, finished or not", () => {
    expect(insteadOfRetry(assistant(running("place_order")))).toContain("Where is my order?");
    expect(insteadOfRetry(assistant(threw("place_order")))).toContain("Where is my order?");
    expect(insteadOfRetry(assistant(tool("place_order", {}, placeOutput("ord_1", [PAV]))))).toBe("Your order was placed.");
    expect(insteadOfRetry(assistant(tool("place_order", {}, refusal("SECOND_CONFIRMATION_REQUIRED"))))).toContain("Nothing was ordered.");
  });

  it("nor after a change to the tray or to an order, done or perhaps done", () => {
    expect(insteadOfRetry(assistant(tool("add_to_cart", { dish_id: "D1702" }, { items: [] })))).toContain("Your tray");
    expect(insteadOfRetry(add(running))).toContain("Your tray");
    expect(insteadOfRetry(add(threw))).toContain("Your tray");
    expect(insteadOfRetry(assistant(running("cancel_order")))).toContain("may have been cancelled");
  });

  it("speaks of the order first", () => {
    expect(insteadOfRetry(assistant(running("place_order"), running("add_to_cart")))).toContain("Your order may have been placed.");
  });
});
