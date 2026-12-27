// The account screens' form logic (components/account/*.ts): reading the forms, checking
// limits, working out which profile fields changed, mapping server errors to fields, and
// clearing the chat on logout. The limits are also checked against the real server code.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { describeFailure, fieldOfServerMessage } from "@/components/account/failures";
import { checkLogin } from "@/components/account/login-form";
import { CHAT_STORAGE_PREFIX, removeChatKeys } from "@/components/account/logout";
import { checkProfile, profileChanges, valuesFromProfile, type ProfileValues } from "@/components/account/profile-form";
import {
  ALLERGY_CHIPS,
  allergenList,
  chooseDiet,
  CITIES,
  errorCount,
  errorsAfterEdit,
  firstWrong,
  fixCount,
  LIMITS,
  MESSAGES,
  splitAllergyWords,
  wholeNumber,
} from "@/components/account/rules";
import { checkSignup, readSignup, SIGNUP_DEFAULTS, SIGNUP_FIELDS, type SignupValues } from "@/components/account/signup-form";
import type { Profile } from "@/lib/client/api";
import { ApiError } from "@/lib/client/fetch";
import * as config from "@/lib/config";
import type { Db, Queryable } from "@/lib/db/client";
import { ALLERGEN_TAGS } from "@/lib/domain/allergens";
import { DomainError } from "@/lib/domain/errors";
import { createWebUser, updateProfile } from "@/lib/domain/users";

const filled: SignupValues = {
  ...SIGNUP_DEFAULTS,
  diet: "veg",
  city: "Delhi",
  email: "aarav@example.com",
  password: "long enough",
};

// ---- Shared rules ----

describe("allergies", () => {
  it("splits the typed words at commas and drops blanks", () => {
    expect(splitAllergyWords(" mushrooms, sesame ,, ")).toEqual(["mushrooms", "sesame"]);
    expect(splitAllergyWords("")).toEqual([]);
  });

  it("sends the ticked chips in chip order, then every typed word", () => {
    const food = { diet: "veg" as const, allergens: ["egg" as const, "peanut" as const], otherAllergens: "kiwi, sesame seeds" };
    expect(allergenList(food)).toEqual(["peanut", "egg", "kiwi", "sesame seeds"]);
  });

  it("picking Vegan ticks Dairy and Egg once, and changing the diet again unticks nothing", () => {
    const vegan = chooseDiet({ ...filled, allergens: ["egg"] }, "vegan");
    expect(vegan.diet).toBe("vegan");
    expect(vegan.allergens).toEqual(["egg", "dairy"]);
    expect(chooseDiet(vegan, "nonveg").allergens).toEqual(["egg", "dairy"]);
  });
});

describe("wholeNumber", () => {
  it.each([
    ["2000", 2000],
    ["2,000", 2000],
    ["1,00,000", 100000],
    [" 30 ", 30],
    ["0030", 30],
  ])("reads %j as %d", (text, number) => {
    expect(wholeNumber(text)).toBe(number);
  });

  it.each(["", "abc", "-5", "2.5", "₹200", "1e3"])("refuses %j", (text) => {
    expect(wholeNumber(text)).toBeNull();
  });
});

describe("errorsAfterEdit", () => {
  it("clears a field's error once the field is right", () => {
    expect(errorsAfterEdit({ email: MESSAGES.email }, "email", {})).toEqual({});
  });

  it("updates the error while the field is still wrong", () => {
    expect(errorsAfterEdit({ password: MESSAGES.password }, "password", { password: MESSAGES.passwordTooLong })).toEqual({
      password: MESSAGES.passwordTooLong,
    });
  });

  it("adds no new error while typing", () => {
    expect(errorsAfterEdit({}, "email", { email: MESSAGES.email })).toEqual({});
  });

  it("keeps errors on other fields, including the server's", () => {
    const shown = { email: "An account with this email already exists." };
    expect(errorsAfterEdit(shown, "name", {})).toEqual(shown);
  });

  it("ticking No time limit clears the time error", () => {
    expect(errorsAfterEdit({ eta: MESSAGES.eta }, "noEtaLimit", {})).toEqual({});
  });
});

describe("error counts", () => {
  it("counts, words and orders the wrong fields", () => {
    const errors = { password: "x", eta: "y" };
    expect(errorCount(errors)).toBe(2);
    expect(fixCount(2)).toBe("Fix 2 things");
    expect(fixCount(1)).toBe("Fix 1 thing");
    expect(firstWrong(errors, SIGNUP_FIELDS)).toBe("eta");
    expect(firstWrong({}, SIGNUP_FIELDS)).toBeUndefined();
  });
});

// ---- Sign-up ----

describe("checkSignup", () => {
  it("starts with budget 2000 and time 30, which pass; the required answers do not", () => {
    expect(checkSignup(SIGNUP_DEFAULTS)).toEqual({
      diet: MESSAGES.diet,
      city: MESSAGES.city,
      email: MESSAGES.email,
      password: MESSAGES.password,
    });
  });

  it("passes a filled form", () => {
    expect(checkSignup(filled)).toEqual({});
  });

  it.each([
    ["budget 0", { budget: "0" }, "budget", MESSAGES.budget],
    ["budget above 1,00,000", { budget: "100001" }, "budget", MESSAGES.budget],
    ["budget in words", { budget: "two thousand" }, "budget", MESSAGES.budget],
    ["empty budget", { budget: "" }, "budget", MESSAGES.budget],
    ["time 0", { eta: "0" }, "eta", MESSAGES.eta],
    ["time above 240", { eta: "241" }, "eta", MESSAGES.eta],
    ["an email without a dot", { email: "aarav@example" }, "email", MESSAGES.email],
    ["a 7-character password", { password: "1234567" }, "password", MESSAGES.password],
    ["a 201-character password", { password: "p".repeat(201) }, "password", MESSAGES.passwordTooLong],
    ["a 101-character name", { name: "n".repeat(101) }, "name", MESSAGES.name],
    ["a 301-character address", { address: "a".repeat(301) }, "address", MESSAGES.address],
    ["a 201-character allergy", { otherAllergens: "x".repeat(201) }, "otherAllergens", MESSAGES.allergyTooLong],
  ] as const)("marks %s", (_, change, field, message) => {
    expect(checkSignup({ ...filled, ...change })).toEqual({ [field]: message });
  });

  it.each([
    ["budget 1", { budget: "1" }],
    ["budget 1,00,000", { budget: "1,00,000" }],
    ["time 1", { eta: "1" }],
    ["time 240", { eta: "240" }],
    ["any time when there is no limit", { eta: "", noEtaLimit: true }],
    ["an 8-character password", { password: "12345678" }],
    ["a password with spaces at the ends", { password: "  secret  " }],
    ["a 100-character name", { name: "n".repeat(100) }],
    ["an address that is 300 characters once trimmed", { address: ` ${"a".repeat(300)} ` }],
    ["a 200-character allergy", { otherAllergens: "x".repeat(200) }],
  ] as const)("allows %s", (_, change) => {
    expect(checkSignup({ ...filled, ...change })).toEqual({});
  });

  it("counts chips and typed words together against the limit of 30", () => {
    const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(", ");
    const allChips = { ...filled, allergens: [...ALLERGY_CHIPS] };
    expect(checkSignup({ ...allChips, otherAllergens: words(23) })).toEqual({});
    expect(checkSignup({ ...allChips, otherAllergens: words(24) })).toEqual({ otherAllergens: MESSAGES.tooManyAllergies });
  });
});

describe("readSignup", () => {
  it("returns the errors when the form is not ready", () => {
    expect(readSignup(SIGNUP_DEFAULTS)).toEqual({ ok: false, errors: checkSignup(SIGNUP_DEFAULTS) });
  });

  it("builds the request body, keeping every typed allergy and trimming text", () => {
    const result = readSignup({
      ...filled,
      diet: "vegan",
      allergens: ["dairy", "egg", "peanut"],
      otherAllergens: "mushrooms, sesame",
      address: "  B-14, Lajpat Nagar II ",
      budget: "1,500",
      eta: "45",
      name: " Aarav ",
      email: " Aarav@Example.com ",
      password: " pass word ",
    });
    expect(result).toEqual({
      ok: true,
      body: {
        email: "Aarav@Example.com",
        password: " pass word ",
        name: "Aarav",
        diet: "vegan",
        allergens: ["peanut", "dairy", "egg", "mushrooms", "sesame"],
        city: "Delhi",
        address_line: "B-14, Lajpat Nagar II",
        budget_inr: 1500,
        eta_cap_minutes: 45,
      },
    });
  });

  it("sends no time limit as null", () => {
    const result = readSignup({ ...filled, noEtaLimit: true, eta: "999" });
    expect(result.ok && result.body.eta_cap_minutes).toBeNull();
  });
});

// ---- Log in ----

describe("checkLogin", () => {
  it("marks an empty or malformed email and an empty password, and nothing else", () => {
    expect(checkLogin({ email: "", password: "" })).toEqual({ email: MESSAGES.email, password: MESSAGES.loginPassword });
    expect(checkLogin({ email: "a@b.in", password: "x" })).toEqual({});
  });
});

// ---- Profile ----

const savedProfile: Profile = {
  id: "u1",
  email: "aarav@example.com",
  name: "Aarav",
  is_eval: false,
  diet: "veg",
  allergens: ["peanut", "dairy"],
  other_allergens: ["mushrooms", "sesame seeds"],
  city: "Delhi",
  address_line: "B-14, Lajpat Nagar II",
  lat: 28.6,
  lng: 77.2,
  budget_inr: 1500,
  eta_cap_minutes: 30,
  food_notes: "Less oil.",
  created_at: "2026-12-23T10:00:00.000Z",
};

describe("valuesFromProfile", () => {
  it("fills the form from a saved profile, with the words the server could not check in the text box", () => {
    expect(valuesFromProfile(savedProfile)).toEqual({
      diet: "veg",
      allergens: ["peanut", "dairy"],
      otherAllergens: "mushrooms, sesame seeds",
      foodNotes: "Less oil.",
      city: "Delhi",
      address: "B-14, Lajpat Nagar II",
      budget: "1500",
      eta: "30",
      noEtaLimit: false,
      name: "Aarav",
    });
  });

  it("shows no time limit ticked, with 30 ready in the box, and empty text for missing values", () => {
    const values = valuesFromProfile({ ...savedProfile, eta_cap_minutes: null, name: null, address_line: null, food_notes: null });
    expect(values).toMatchObject({ noEtaLimit: true, eta: "30", name: "", address: "", foodNotes: "" });
  });

  it("never drops a saved allergy that has no chip", () => {
    const values = valuesFromProfile({ ...savedProfile, allergens: ["peanut", "sesame"], other_allergens: [] });
    expect(values.allergens).toEqual(["peanut"]);
    expect(values.otherAllergens).toBe("sesame");
  });
});

describe("profileChanges", () => {
  const saved = valuesFromProfile(savedProfile);
  const edit = (change: Partial<ProfileValues>) => profileChanges(saved, { ...saved, ...change });

  it("is empty when nothing changed, or only the way it is written", () => {
    expect(edit({})).toEqual({});
    expect(edit({ budget: "1,500", name: "Aarav ", otherAllergens: "mushrooms,sesame seeds , " })).toEqual({});
  });

  it("sends only the changed fields", () => {
    expect(edit({ budget: "900", address: " Flat 2 " })).toEqual({ budget_inr: 900, address_line: "Flat 2" });
  });

  it("sends the whole allergy list when a chip changes, with the typed words", () => {
    expect(edit({ allergens: ["dairy"] })).toEqual({ allergens: ["dairy", "mushrooms", "sesame seeds"] });
  });

  it("sends the whole list when only the typed words change", () => {
    expect(edit({ otherAllergens: "mushrooms" })).toEqual({ allergens: ["peanut", "dairy", "mushrooms"] });
  });

  it("sends an empty list when every allergy is cleared", () => {
    expect(edit({ allergens: [], otherAllergens: "" })).toEqual({ allergens: [] });
  });

  it("sends Vegan with the allergies it ticked", () => {
    expect(profileChanges(saved, chooseDiet(saved, "vegan"))).toEqual({
      diet: "vegan",
      allergens: ["peanut", "dairy", "egg", "mushrooms", "sesame seeds"],
    });
  });

  it("sends no time limit as null, and a cleared name or note as empty text", () => {
    expect(edit({ noEtaLimit: true })).toEqual({ eta_cap_minutes: null });
    expect(edit({ name: "", foodNotes: " " })).toEqual({ name: "", food_notes: "" });
  });

  it("counts a wrong number as a change, so the save bar shows and the check can explain it", () => {
    expect(Object.keys(edit({ budget: "abc" }))).toEqual(["budget_inr"]);
  });
});

describe("checkProfile", () => {
  const saved = valuesFromProfile(savedProfile);

  it("passes a saved profile and uses the sign-up rules", () => {
    expect(checkProfile(saved)).toEqual({});
    expect(checkProfile({ ...saved, budget: "0", eta: "500" })).toEqual({ budget: MESSAGES.budget, eta: MESSAGES.eta });
  });

  it("marks food notes over 500 characters", () => {
    expect(checkProfile({ ...saved, foodNotes: "n".repeat(500) })).toEqual({});
    expect(checkProfile({ ...saved, foodNotes: "n".repeat(501) })).toEqual({ foodNotes: MESSAGES.foodNotes });
  });
});

// ---- Server errors ----

describe("describeFailure", () => {
  const apiError = (code: ConstructorParameters<typeof ApiError>[0], message = "x", status = 400) =>
    new ApiError(code, message, "Some next step for the AI.", status);

  it.each([
    ["EMAIL_TAKEN", { kind: "emailTaken" }],
    ["INVALID_CREDENTIALS", { kind: "wrongPassword" }],
    ["UNAUTHORIZED", { kind: "loggedOut" }],
    ["ABORTED", { kind: "aborted" }],
    ["INTERNAL", { kind: "server" }],
    ["RATE_LIMITED", { kind: "server" }],
  ] as const)("%s", (code, failure) => {
    expect(describeFailure(apiError(code), true)).toEqual(failure);
  });

  it("tells offline from no answer", () => {
    expect(describeFailure(apiError("NETWORK", "Could not reach Twiggy.", 0), false)).toEqual({ kind: "offline" });
    expect(describeFailure(apiError("NETWORK", "Twiggy took too long to answer.", 0), true)).toEqual({ kind: "noAnswer" });
  });

  it("puts the field's own words under a refused field, or the server's if it has none; anything else goes in the box", () => {
    expect(describeFailure(apiError("INVALID_INPUT", "budget must be a whole number from 1 to 100000."), true)).toEqual({
      kind: "field",
      field: "budget",
      message: MESSAGES.budget,
    });
    expect(describeFailure(apiError("INVALID_INPUT", "allergens must be a list."), true)).toMatchObject({
      field: "otherAllergens",
      message: "allergens must be a list.",
    });
    expect(describeFailure(apiError("INVALID_INPUT", "The request body must be valid JSON."), true)).toEqual({ kind: "server" });
    expect(describeFailure(new Error("boom"), true)).toEqual({ kind: "server" });
  });

  it("does not match words from the prototype", () => {
    expect(fieldOfServerMessage("constructor is odd")).toBeNull();
  });
});

// ---- Logout ----

describe("removeChatKeys", () => {
  it("removes every chat key, including neighbours, and keeps the rest", () => {
    const store = new Map([
      [`${CHAT_STORAGE_PREFIX}-messages`, "[]"],
      [`${CHAT_STORAGE_PREFIX}-draft`, "hi"],
      ["theme", "dark"],
      [`${CHAT_STORAGE_PREFIX}`, "x"],
    ]);
    const storage = {
      get length() {
        return store.size;
      },
      key: (i: number) => [...store.keys()][i] ?? null,
      removeItem: (key: string) => void store.delete(key),
    };
    removeChatKeys(storage);
    expect([...store.keys()]).toEqual(["theme"]);
  });
});

// ---- Against the server ----

describe("the copied limits match the server", () => {
  it("matches the exported constants", () => {
    expect(LIMITS).toMatchObject({
      budgetMin: config.BUDGET_MIN_INR,
      budgetMax: config.BUDGET_MAX_INR,
      etaMin: config.ETA_CAP_MIN_MINUTES,
      etaMax: config.ETA_CAP_MAX_MINUTES,
      passwordMin: config.PASSWORD_MIN_LENGTH,
      passwordMax: config.PASSWORD_MAX_LENGTH,
    });
    expect(CITIES).toEqual(config.CITIES);
    expect([...ALLERGY_CHIPS].sort()).toEqual([...ALLERGEN_TAGS].sort());
    expect(SIGNUP_DEFAULTS.budget).toBe(String(config.DEFAULT_BUDGET_INR));
    expect(SIGNUP_DEFAULTS.eta).toBe(String(config.DEFAULT_ETA_CAP_MINUTES));
  });

  // A body that passes validation: the server then reaches the database, which this fake lacks.
  const valid = { email: "a@b.in", password: "long enough", diet: "veg", city: "Delhi" };

  /** The server's validation error for a sign-up body, or null if it passed validation. */
  async function signupRefusal(body: Record<string, unknown>): Promise<DomainError | null> {
    try {
      await createWebUser({} as Db, { ...valid, ...body });
    } catch (err) {
      return err instanceof DomainError ? err : null;
    }
    return null;
  }

  async function profileRefusal(body: Record<string, unknown>): Promise<DomainError | null> {
    try {
      await updateProfile({} as Queryable, "u1", body);
    } catch (err) {
      return err instanceof DomainError ? err : null;
    }
    return null;
  }

  const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`);

  it.each([
    ["name", { name: "n".repeat(LIMITS.name) }, { name: "n".repeat(LIMITS.name + 1) }, "name"],
    ["address", { address_line: "a".repeat(LIMITS.address) }, { address_line: "a".repeat(LIMITS.address + 1) }, "address"],
    ["allergy length", { allergens: ["x".repeat(LIMITS.allergyLength)] }, { allergens: ["x".repeat(LIMITS.allergyLength + 1)] }, "otherAllergens"],
    ["allergy count", { allergens: words(LIMITS.allergyCount) }, { allergens: words(LIMITS.allergyCount + 1) }, "otherAllergens"],
    ["budget", { budget_inr: LIMITS.budgetMax }, { budget_inr: LIMITS.budgetMax + 1 }, "budget"],
    ["time limit", { eta_cap_minutes: LIMITS.etaMax }, { eta_cap_minutes: LIMITS.etaMax + 1 }, "eta"],
    ["email", { email: "a@b.in" }, { email: "a@b" }, "email"],
    ["password", { password: "p".repeat(LIMITS.passwordMin) }, { password: "p".repeat(LIMITS.passwordMin - 1) }, "password"],
    ["diet", { diet: "vegan" }, { diet: "fish" }, "diet"],
    ["city", { city: "Pune" }, { city: "Paris" }, "city"],
  ])("sign-up %s: the server takes the edge and refuses past it, naming our field", async (_, ok, bad, field) => {
    expect(await signupRefusal(ok)).toBeNull();
    const refusal = await signupRefusal(bad);
    expect(refusal?.code).toBe("INVALID_INPUT");
    expect(describeFailure(new ApiError("INVALID_INPUT", refusal!.message, refusal!.nextStep, 400), true)).toMatchObject({
      kind: "field",
      field,
    });
  });

  it("profile food notes: the server takes 500 characters and refuses 501, naming our field", async () => {
    expect(await profileRefusal({ food_notes: "n".repeat(LIMITS.foodNotes) })).toBeNull();
    const refusal = await profileRefusal({ food_notes: "n".repeat(LIMITS.foodNotes + 1) });
    expect(fieldOfServerMessage(refusal!.message)).toBe("foodNotes");
    expect(fieldOfServerMessage((await profileRefusal({ allergens: null }))!.message)).toBe("otherAllergens");
  });
});

describe("account files import server code only as types", () => {
  const dir = join(__dirname, "..", "..", "components/account");
  const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f));

  it.each(files)("%s", (file) => {
    const source = readFileSync(join(dir, file), "utf8");
    const imports = [...source.matchAll(/^import\s+(type\s+)?[^;]*?from\s+"([^"]+)";/gm)];
    const serverValueImports = imports
      .filter(([, isType, from]) => !isType && from.startsWith("@/lib/") && !from.startsWith("@/lib/client/"))
      .map(([statement]) => statement);
    expect(serverValueImports).toEqual([]);
  });
});
