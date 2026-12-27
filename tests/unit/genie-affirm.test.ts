import { describe, expect, it } from "vitest";
import { isAffirmative } from "@/lib/genie/affirm";

describe("isAffirmative: yes", () => {
  const yes = [
    // From the brief
    "yes", "Yes please", "haan", "haan ji", "ok order kar do", "theek hai", "हाँ", "जी हाँ", "हाँ कर दो",
    "place it", "go ahead", "confirm",
    // Our own
    "YES!", "yes.", "  Yes please  ", "yesss", "haaan", "okkk", "Okay", "ok done", "yes, place the order",
    "confirm order", "haan bhai kar do", "ji", "हां", "ठीक है", "जी", "thik h", "sure", "yep", "yeah go ahead",
    "kar do", "bilkul", "ha", "ok fine", "haan haan", "haan ji order kar do",
  ];
  it.each(yes)("%s", (message) => {
    expect(isAffirmative(message)).toBe(true);
  });
});

describe("isAffirmative: not yes", () => {
  const notYes = [
    // From the brief: questions, negations, change requests, numbers, dishes, empty, long, "ok" inside other text
    "yes?", "is it ok?", "should I?", "kya order ho gaya", "no", "nahi", "mat karo", "ruko", "wait", "cancel",
    "not yet", "no, don't", "yes but make it two", "haan lekin paneer hatao", "ok add one more", "2", "two",
    "paneer biryani", "", "   ", "!!!",
    "yes I think that is fine but can you also check whether they have something cheaper",
    "ok so what else is there", "ok i will think",
    // Our own
    "yes and add a coke", "haan aur ek raita", "ok make it 2", "yes, 3 of them", "change it", "haan par baad mein",
    "हाँ लेकिन रुको", "नहीं", "मत", "ok wait", "no yes", "yes no", "okay?", "haan na", "dont place it",
    "do it later", "ok remove the dosa", "yes swap the naan", "👍", "fine", "done", "ha ha", "haha", "ha ha ha", "हा हा", "ok order kar do na", "yes yes yes yes yes yes yes yes yes yes yes",
  ];
  it.each(notYes)("%j", (message) => {
    expect(isAffirmative(message)).toBe(false);
  });

  it("refuses anything that is not a string", () => {
    expect(isAffirmative(undefined as unknown as string)).toBe(false);
    expect(isAffirmative(42 as unknown as string)).toBe(false);
  });
});
