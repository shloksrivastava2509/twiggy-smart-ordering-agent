import { describe, expect, it } from "vitest";
import { joinResults } from "@/components/voice/listener";
import { repairHeard } from "@/components/voice/heard";
import { hasUnclearAmount, parseBudget } from "@/lib/domain/stated-limits";
import { acceptedPrice, readSessionLimits } from "@/lib/genie/session";

describe("amounts said in words", () => {
  it.each([
    ["kuch spicy veg khana teen sau ke andar", 300, "flexible"],
    ["teen sau pachaas rupaye ke andar", 350, "flexible"],
    ["sirf dhai sau", 250, "strict"],
    ["saadhe teen sau ke andar", 350, "flexible"],
    ["ek hazaar ke andar", 1000, "flexible"],
    ["under three hundred", 300, "flexible"],
    ["तीन सौ के अंदर", 300, "flexible"],
    ["paanch sau se zyada nahi", 500, "strict"],
  ])("%s", (text, maxTotal, mode) => {
    expect(parseBudget(text)).toEqual({ maxTotal, mode });
  });

  it("accepts a price said in words", () => {
    expect(acceptedPrice("teen sau chalega")).toBe(300);
  });

  it.each(["do biryani", "mujhe do", "sirf teen", "mausau ke andar"])("%s is no amount", (text) => {
    expect(parseBudget(text)).toBeNull();
  });
});

describe("misheard sau", () => {
  it.each([
    ["teen jau ke andar", "teen sau ke andar"],
    ["kuch spicy Teen jo ke andar", "kuch spicy Teen sau ke andar"],
    ["chaar so rupaye tak", "chaar sau rupaye tak"],
    ["3 jau", "3 sau"],
    ["kuch Khana Hai theme Song Ke Andar", "kuch Khana Hai teen sau Ke Andar"],
    ["punch so rupees", "paanch sau rupees"],
  ])("%s becomes %s", (heard, said) => {
    expect(repairHeard(heard)).toBe(said);
  });

  it.each(["mujhe do jo spicy ho", "do jo sabse sasta ho", "teen sau ke andar", "so give me two", "haan do", "play the theme song", "start so that I can eat", "team ke liye khana"])("%s is left alone", (text) => {
    expect(repairHeard(text)).toBe(text);
  });

  it("is repaired in the words on screen while the user is still speaking", () => {
    const heard = [Object.assign([{ transcript: "teen jau" }], { isFinal: false })];
    expect(joinResults(heard)).toEqual({ text: "teen sau", final: false });
  });
});

describe("a price limit whose number was not understood", () => {
  it.each(["kuch khana hai theme song ke andar", "spicy veg blue moon rupaye ke andar", "blue moon ke andar kuch khana hai", "नीला चाँद के अंदर"])("%s", (text) => {
    expect(hasUnclearAmount(text)).toBe(true);
  });

  it.each([
    "teen sau ke andar", "300 ke andar", "30 minute ke andar", "aadhe ghante ke andar", "mere budget ke andar",
    "kuch spicy khana", "under 300", "haan",
    // "inside", not a limit
    "is biryani ke andar egg hai kya?", "cart ke andar kya hai", "samose ke andar kya hota hai", "is dish ke andar nuts hai",
  ])("%s is clear", (text) => {
    expect(hasUnclearAmount(text)).toBe(false);
  });

  const budgetAfter = (...texts: string[]) => readSessionLimits(texts.map((text) => ({ kind: "user" as const, text }))).budget;

  it("takes a bare amount as the answer, but only right after", () => {
    const unclear = "kuch khana hai blue moon ke andar";
    expect(budgetAfter(unclear, "teen sau")).toEqual({ maxTotal: 300, mode: "flexible" });
    expect(budgetAfter(unclear, "300 rupees")).toEqual({ maxTotal: 300, mode: "flexible" });
    expect(budgetAfter(unclear, "300 rupees please")).toEqual({ maxTotal: 300, mode: "flexible" });
    expect(budgetAfter(unclear, "300 hai ji")).toEqual({ maxTotal: 300, mode: "flexible" });
    expect(budgetAfter(unclear, "2")).toBeNull();
    expect(budgetAfter(unclear, "kuch bhi", "300")).toBeNull();
    expect(budgetAfter("kuch khana hai", "300")).toBeNull();
  });
});
