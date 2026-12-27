"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { buttonClass } from "@/components/ui/button-class";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { signup } from "@/lib/client/api";
import type { City } from "@/lib/config";
import { AccountShell } from "./AccountShell";
import { describeFailure, type Failure } from "./failures";
import { AllergyQuestion, DietQuestion } from "./FoodQuestions";
import { useFocusLater } from "./focus";
import { LimitFields } from "./LimitFields";
import { PasswordField } from "./PasswordField";
import { ProblemBox } from "./ProblemBox";
import { Question, QuestionHeading } from "./Question";
import { chooseDiet, CITIES, errorsAfterEdit, fixCount, type DietChoice, type Errors } from "./rules";
import { checkSignup, isSignupField, readSignup, SIGNUP_DEFAULTS, SIGNUP_FIELDS, type SignupField, type SignupValues } from "./signup-form";
import { StatusRegion, useStatus } from "./StatusRegion";
import form from "./form.module.css";
import styles from "./SignupScreen.module.css";

const CITY_OPTIONS = CITIES.map((city) => ({ value: city, label: city }));

/** How the error box names each field. */
const FIELD_NAMES: Readonly<Record<SignupField, string>> = {
  diet: "What you eat",
  otherAllergens: "Other allergies",
  city: "City",
  address: "Address",
  budget: "Budget per order",
  eta: "Delivery time limit",
  name: "Name",
  email: "Email",
  password: "Password",
};

const EMAIL_TAKEN = "An account with this email already exists.";
const OFFLINE = "You’re offline. Nothing was sent.";
const SERVER_TROUBLE = "Something went wrong on our side. Try again shortly.";
const PROBLEM_ID = "signup-problem";

const fieldId = (field: SignupField) => `signup-${field}`;

/** The field a failed sign-up belongs to, with the words for under it; null means the error box. */
function refusedField(failure: Failure): { field: SignupField; message: string } | null {
  if (failure.kind === "emailTaken") return { field: "email", message: EMAIL_TAKEN };
  if (failure.kind === "field" && isSignupField(failure.field)) return { field: failure.field, message: failure.message };
  return null;
}

/** The error box: a title, and links to the wrong fields (none for a server problem). */
type Problem = { title: string; fields: readonly SignupField[] };

/** Sign-up: five short questions, diet and allergies first (specs/auth.md). */
export function SignupScreen() {
  const router = useRouter();
  const [values, setValues] = useState<SignupValues>(SIGNUP_DEFAULTS);
  const [errors, setErrors] = useState<Errors<SignupField>>({});
  const [problem, setProblem] = useState<Problem | null>(null);
  const [sending, setSending] = useState(false);
  const focusLater = useFocusLater();
  const { status, announce } = useStatus();

  function update(next: SignupValues, edited: keyof SignupValues) {
    setValues(next);
    setErrors((shown) => errorsAfterEdit(shown, edited, checkSignup(next)));
  }

  function set<Field extends keyof SignupValues>(field: Field, value: SignupValues[Field]) {
    update({ ...values, [field]: value }, field);
  }

  function pickDiet(diet: DietChoice) {
    const next = chooseDiet(values, diet);
    if (next.allergens.length > values.allergens.length) announce("Dairy and Egg are now ticked in your allergies.");
    update(next, "diet");
  }

  /** Leaving a field with something typed in it shows its error at once. Empty fields wait for submit. */
  function checkOnBlur(field: SignupField) {
    const message = checkSignup(values)[field];
    if (message && values[field].trim() !== "") setErrors((shown) => ({ ...shown, [field]: message }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;

    const result = readSignup(values);
    if (!result.ok) {
      const wrong = SIGNUP_FIELDS.filter((field) => result.errors[field]);
      setErrors(result.errors);
      setProblem({ title: `${fixCount(wrong.length)} before we can create your account.`, fields: wrong });
      focusLater(PROBLEM_ID);
      return;
    }

    setSending(true);
    setProblem(null);
    try {
      await signup(result.body);
      // The chat page is rendered on the server per request, so it sees the new session cookie.
      // The button stays busy until the chat appears.
      router.replace("/chat");
    } catch (error) {
      setSending(false);
      const failure = describeFailure(error, navigator.onLine);
      const refused = refusedField(failure);
      if (refused) {
        // One field was refused: the message goes under it, and everything typed stays.
        setErrors((shown) => ({ ...shown, [refused.field]: refused.message }));
        focusLater(fieldId(refused.field));
      } else {
        setProblem({ title: failure.kind === "offline" ? OFFLINE : SERVER_TROUBLE, fields: [] });
        focusLater(PROBLEM_ID);
      }
    }
  }

  return (
    <AccountShell
      width="medium"
      headerEnd={
        <Link className={buttonClass("pill")} href="/login">
          Log in
        </Link>
      }
      eyebrow="New here"
      title="Five quick questions"
      lead="Genie keeps to these on every order. Change them any time in your profile."
      panelExtra={<WhyList />}
    >
      {/* method="post": if the button is pressed before the page's script loads, nothing typed
          ends up in the address bar. The inputs have no names, so nothing secret is sent either. */}
      <form method="post" noValidate onSubmit={submit} className={form.form}>
        {problem && (
          <ProblemBox
            id={PROBLEM_ID}
            title={problem.title}
            links={problem.fields.map((field) => ({ id: fieldId(field), label: FIELD_NAMES[field] }))}
          />
        )}

        <div>
          <div id={fieldId("diet")} className={form.question}>
            <DietQuestion
              legend={<QuestionHeading number="01">What do you eat?</QuestionHeading>}
              value={values.diet}
              onChange={pickDiet}
              error={errors.diet}
            />
          </div>

          <div className={`${form.question} ${form.fields}`}>
            <AllergyQuestion
              legend={<QuestionHeading number="02">Any allergies?</QuestionHeading>}
              otherId={fieldId("otherAllergens")}
              allergens={values.allergens}
              other={values.otherAllergens}
              onAllergens={(allergens) => set("allergens", allergens)}
              onOther={(text) => set("otherAllergens", text)}
              onOtherBlur={() => checkOnBlur("otherAllergens")}
              error={errors.otherAllergens}
            />
          </div>

          <Question number="03" title="Where do we deliver?">
            <Select
              id={fieldId("city")}
              label="City"
              required
              placeholder="Choose your city"
              options={CITY_OPTIONS}
              autoComplete="address-level2"
              value={values.city}
              // The options are CITIES, so the value is always one of them.
              onChange={(event) => set("city", event.target.value as City)}
              error={errors.city}
            />
            <TextField
              id={fieldId("address")}
              label="Address"
              placeholder="Flat, street, area"
              hint="Delivery times are measured from the city centre."
              autoComplete="street-address"
              value={values.address}
              onChange={(event) => set("address", event.target.value)}
              onBlur={() => checkOnBlur("address")}
              error={errors.address}
            />
          </Question>

          <Question number="04" title="How much, how fast?">
            <LimitFields
              idPrefix="signup"
              values={values}
              errors={errors}
              onChange={set}
              onNoLimit={(noLimit) => set("noEtaLimit", noLimit)}
              onBlur={checkOnBlur}
              help="Genie asks you to confirm the exact amount for any order above this or above ₹2,000."
            />
          </Question>

          <Question number="05" title="Your account">
            <TextField
              id={fieldId("name")}
              label="Name"
              autoComplete="name"
              value={values.name}
              onChange={(event) => set("name", event.target.value)}
              onBlur={() => checkOnBlur("name")}
              error={errors.name}
            />
            <div className={form.withLink}>
              <TextField
                id={fieldId("email")}
                label="Email"
                required
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                value={values.email}
                onChange={(event) => set("email", event.target.value)}
                onBlur={() => checkOnBlur("email")}
                error={errors.email}
              />
              {errors.email === EMAIL_TAKEN && (
                <p className={form.fieldLink}>
                  <Link href="/login">Log in instead</Link>
                </p>
              )}
            </div>
            <PasswordField
              id={fieldId("password")}
              label="Password"
              required
              autoComplete="new-password"
              hint="At least 8 characters."
              value={values.password}
              onChange={(event) => set("password", event.target.value)}
              onBlur={() => checkOnBlur("password")}
              error={errors.password}
            />
          </Question>
        </div>

        <Button type="submit" size="lg" busy={sending} busyLabel="Creating account…" className={form.submit}>
          Create account
        </Button>
        <p className={form.after}>
          Already have an account? <Link href="/login">Log in</Link>
        </p>
      </form>
      <StatusRegion status={status} />
    </AccountShell>
  );
}

/** What each answer is for, in the wide-screen panel. Line 04 is the lead's wording. */
const WHY = [
  "Genie only shows dishes you eat.",
  "Dishes with your allergens are blocked, and Genie says why.",
  "Only restaurants in your city.",
  "Totals include 5% GST and ₹30 delivery. Above your budget, Genie asks you twice.",
  "Your account, to keep all of this.",
];

function WhyList() {
  return (
    <ol className={styles.why}>
      {WHY.map((line, index) => (
        <li key={line} className={styles.reason}>
          <span className={styles.number}>{String(index + 1).padStart(2, "0")}</span>
          <span>{line}</span>
        </li>
      ))}
    </ol>
  );
}
