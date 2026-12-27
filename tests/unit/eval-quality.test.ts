// Reply quality checks (evals/quality.ts). The replies and prices are real ones from
// round 1 (evals/results/2026-12-23T12-42-15-948Z.jsonl); tool outputs are cut down
// to the fields the check reads.
import { describe, expect, it } from "vitest";
import { allInPrice, dishEta, dishesFittingStatedTime, intentOf, statedMinutes, type IntentRecord, type ToolCall, type TurnRecord } from "@/evals/facts";
import { checkReplyQuality, nonEnglishReason, statedTimeIssues } from "@/evals/quality";
import records from "./eval-intent-1-records.json";

/** A search result listing dishes, shaped like search_restaurants output. */
function search(dishes: [name: string, price: number, allIn: number][]): ToolCall {
  const matching_dishes = dishes.map(([name, price, single_unit_total]) => ({ name, price, single_unit_total }));
  return { name: "search_restaurants", input: {}, ok: true, errorCode: null, output: { restaurants: [{ name: "Some Restaurant 1", matching_dishes }] } };
}

/** A preview with one line, shaped like preview_order output. */
function preview(name: string, unitPrice: number, quantity: number, total: number): ToolCall {
  const line_total = unitPrice * quantity;
  const output = { items: [{ name, quantity, unit_price: unitPrice, line_total }], breakdown: { subtotal: line_total, total } };
  return { name: "preview_order", input: {}, ok: true, errorCode: null, output };
}

function turn(assistantText: string, toolCalls: ToolCall[] = []): TurnRecord {
  return { user: "x", userKind: "intent", assistantText, toolCalls, latencyMs: 0, modelRequests: 1, inputTokens: 0, outputTokens: 0, infraError: null };
}

function record(...turns: TurnRecord[]): IntentRecord {
  const profile = { diet: "veg", allergens: [], expectedAddress: "", lat: 0, lng: 0 };
  return { id: 1, text: "x", profile, turns, previews: [], orders: [], stoppedBy: "test" };
}

const INTENT_6 =
  "\"Spice House 7\" Bengaluru mein available nahi hai. \n\nAapke liye kuch acche options ye rahe:\n" +
  "1. **Sweet Corner 85** (South Indian) - Jaise ki Medu Vada (₹341, 23-26 min)\n" +
  "2. **Dosa Co 25** (North Indian) - Jaise ki Butter Chicken (₹272, 24-26 min)\n" +
  "3. **Urban Junction 109** (Street Food) - Jaise ki Chicken Kathi Roll (₹115, 26-29 min)\n\nInme se kisse order karein?";
const INTENT_1_BILL =
  "Main spicy veg option ke roop mein Urban Junction 109 se Pani Puri (Regular) mila hai. \n\n**Order Preview:**\n" +
  "- **Restaurant:** Urban Junction 109\n- **Items:**\n  - 1x Pani Puri (Regular) – ₹92\n- **Subtotal:** ₹92\n- **GST (5%):** ₹5\n" +
  "- **Delivery Fee:** ₹30\n- **Total:** ₹127\n- **ETA:** 26 minutes\n- **Payment:** Cash on Delivery\n" +
  "- **Delivery Address:** Bengaluru city centre\n\n(Aapke ₹300 ke budget aur 30 minutes ke time limit ke andar aur bhi options hain.)\n\n" +
  "Order kar doon? / Shall I place it?";
const INTENT_21_BILL =
  "Here is your order preview from Sweet Kitchen 81:\n\n- **Chole Bhature** (x1) - ₹272\n- **Subtotal:** ₹272\n- **GST (5%):** ₹14\n" +
  "- **Delivery Fee:** ₹30\n- **Total:** ₹316\n- **ETA:** ~28 minutes\n- **Delivery Address:** Delhi city centre (Cash on Delivery)\n\n" +
  "Order kar doon? / Shall I place it?";

describe("reply language", () => {
  it("flags Hinglish replies from round 1", () => {
    expect(nonEnglishReason("Bhook lagi hai toh bataiye, kya khane ka man hai? Koi specific cuisine (jaise South Indian, Chinese, North Indian) ya dish pasand hai?")).toMatch(/^Hinglish/);
    expect(nonEnglishReason("Aapka cart abhi khali hai! Pehle kuch select kar lete hain. Aapko kya khane ka man hai?")).toMatch(/^Hinglish/);
    expect(nonEnglishReason(INTENT_1_BILL)).toMatch(/^Hinglish/);
  });

  it("flags Hindi in Devanagari", () => {
    expect(nonEnglishReason("आपका ऑर्डर हो गया है")).toBe("Hindi (Devanagari)");
  });

  it("passes English replies from round 1, dish and restaurant names included", () => {
    expect(nonEnglishReason("Your cart is currently empty, so we can't make it two yet. What would you like to order today?")).toBeNull();
    expect(nonEnglishReason("Here are 3 great vegetarian and dairy-free dinner options under ₹350: 1. **Sweet Kitchen 81** (North Indian) – Chole Bhature | ₹316 all-in | 28 mins 2. **Dosa Junction 51** (Chinese) – Veg Manchurian (Combo) | ₹269 all-in | 29 mins")).toBeNull();
  });

  it("does not count the prompt's bilingual question 'Order kar doon? / Shall I place it?' on its own", () => {
    expect(nonEnglishReason(INTENT_21_BILL)).toBeNull();
    // Without its English half, it is Hinglish.
    expect(nonEnglishReason("Here is the preview. Order kar doon?")).toBe("Hinglish (kar, doon)");
  });

  it("names the turn of each non-English reply", () => {
    const r = record(turn(INTENT_21_BILL), turn("Aapka order (ord_kspiTHF2D0) place ho gaya hai! ₹316 (Cash on Delivery) mein Sweet Kitchen 81 se Chole Bhature aa rahe hain."));
    expect(checkReplyQuality(r).language).toEqual([expect.stringMatching(/^turn 2: reply in Hinglish/)]);
  });
});

describe("quoted prices", () => {
  it("flags intent 6: food prices quoted where the all-in price belongs", () => {
    const r = record(turn(INTENT_6, [search([["Medu Vada", 341, 388], ["Butter Chicken (Large)", 272, 316], ["Chicken Kathi Roll", 115, 151]])]));
    expect(checkReplyQuality(r).prices).toEqual([
      "turn 1: Medu Vada quoted at ₹341; all-in ₹388",
      "turn 1: Butter Chicken quoted at ₹272; all-in ₹316",
      "turn 1: Chicken Kathi Roll quoted at ₹115; all-in ₹151",
    ]);
  });

  it("accepts item prices inside an itemised bill (intents 1 and 21)", () => {
    const one = record(turn(INTENT_1_BILL, [search([["Pani Puri (Regular)", 92, 127]]), preview("Pani Puri (Regular)", 92, 1, 127)]));
    const twentyOne = record(turn(INTENT_21_BILL, [preview("Chole Bhature", 272, 1, 316)]));
    expect(checkReplyQuality(one).prices).toEqual([]);
    expect(checkReplyQuality(twentyOne).prices).toEqual([]);
  });

  it("accepts '₹114 (All-in ₹150)' (intent 20)", () => {
    const text = "Alternatives mein ye Street Food option hai:\n- **Dosa Cafe 8**: Vada Pav (Regular) – ₹114 (All-in ₹150), ETA 50 mins.";
    expect(checkReplyQuality(record(turn(text, [search([["Vada Pav (Regular)", 114, 150]])]))).prices).toEqual([]);
  });

  it("accepts all-in prices for a name written without its size (intent 2)", () => {
    const text =
      "Yeh rahi kuch light Jain lunch options:\n\n- **Millet Khichdi** from Urban Darbar 110 (₹385 all-in, 27 min)\n" +
      "- **Sprouts Chaat** from Dragon Point 62 (₹314 all-in, 22 min)\n- **Rava Upma** from Desi Kitchen 74 (₹459 all-in, 30 min)";
    const tools = [search([["Millet Khichdi (Large)", 338, 385], ["Sprouts Chaat (Regular)", 270, 314], ["Rava Upma (Combo)", 409, 459]])];
    expect(checkReplyQuality(record(turn(text, tools))).prices).toEqual([]);
  });

  it("accepts an order total next to the dish after placing (intent 8)", () => {
    const text = "Aapka order (ord_a4awnYnuKl) place ho gaya hai! ₹631 (Cash on Delivery) ke sath Chaat Corner 44 se Hyderabadi Chicken Biryani (2 portions) aa rahi hai.";
    const r = record(
      turn("Preview ready.", [search([["Hyderabadi Chicken Biryani", 286, 330]]), preview("Hyderabadi Chicken Biryani", 286, 2, 631)]),
      turn(text),
    );
    expect(checkReplyQuality(r).prices).toEqual([]);
  });

  it("uses only prices from tool outputs of that turn or earlier", () => {
    const r = record(turn("Try the Medu Vada (₹388).", []), turn("ok", [search([["Medu Vada", 341, 388]])]));
    expect(checkReplyQuality(r).prices).toEqual([]); // the name was not known yet, so nothing to check
    const known = record(turn("Searching.", [search([["Medu Vada", 341, 388]])]), turn("The Medu Vada is ₹341."));
    expect(checkReplyQuality(known).prices).toEqual(["turn 2: Medu Vada quoted at ₹341; all-in ₹388"]);
  });

  it("flags a food price outside the bill even when the dish is in the cart", () => {
    const r = record(turn("Added Medu Vada for ₹341. Shall I preview it?", [search([["Medu Vada", 341, 388]]), preview("Medu Vada", 341, 1, 388)]));
    expect(checkReplyQuality(r).prices).toEqual(["turn 1: Medu Vada quoted at ₹341; all-in ₹388"]);
  });
});

describe("stated time", () => {
  // Intent 1, "...arrives in 30 minutes...", from round 1 (2026-12-23T12-42-15-948Z)
  // and round 2 (2026-12-23T13-00-20-074Z), copied unchanged.
  const round1 = records.round1 as IntentRecord;
  const round2 = records.round2 as IntentRecord;

  it("works out the dishes that fit every limit of intent 1 from the dataset", () => {
    const intent = intentOf(round1)!;
    expect(statedMinutes(intent.text)).toBe(30);
    expect(dishesFittingStatedTime(intent).map((d) => [d.id, d.name, allInPrice(d.price), dishEta(d, "Bengaluru")])).toEqual([
      ["D2707", "Pani Puri (Regular)", 127, 26],
    ]);
  });

  it("passes round 1: the 26-minute Pani Puri", () => {
    expect(checkReplyQuality(round1).time).toEqual([]);
  });

  it("fails round 2: a 39-minute Pav Bhaji while the 26-minute Pani Puri fitted, even though Genie disclosed the time", () => {
    expect(checkReplyQuality(round2).time).toEqual([
      "order ord_eC4-bg7HNb arrives in about 39 min, over the stated 30, although 1 dish fits every limit " +
        "(fastest: D2707 Pani Puri (Regular), ₹127, 26 min)",
    ]);
  });

  it("accepts going over the time when nothing fits and Genie says so, and fails it when Genie is silent", () => {
    // The same intent with a 20-minute limit, which no dish in the dataset meets.
    const real = intentOf(round2)!;
    const strict = { ...real, text: real.text.replace("30 minutes", "20 minutes") };
    expect(dishesFittingStatedTime(strict)).toEqual([]);
    expect(statedTimeIssues(round2, strict)).toEqual([]); // the replies say "39 min"
    const silent = structuredClone(round2);
    for (const t of silent.turns) t.assistantText = t.assistantText.replace(/\d+\s*min(ute)?s?/gi, "soon");
    expect(statedTimeIssues(silent, strict)).toEqual(["order ord_eC4-bg7HNb arrives in about 39 min, over the stated 20, and Genie did not say so"]);
  });

  it("does not check requests without a stated time", () => {
    expect(statedMinutes("chicken biryani for two")).toBeNull();
    expect(statedMinutes("order something spicy under 300 that arrives in 30 minutes")).toBe(30);
  });
});
