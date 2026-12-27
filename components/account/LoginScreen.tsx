"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { buttonClass } from "@/components/ui/button-class";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { TextField } from "@/components/ui/TextField";
import { login } from "@/lib/client/api";
import { AccountShell } from "./AccountShell";
import { describeFailure } from "./failures";
import { useFocusLater } from "./focus";
import { checkLogin, LOGIN_FIELDS, type LoginField, type LoginValues } from "./login-form";
import { LOGGED_OUT_PARAM } from "./logout";
import { PasswordField } from "./PasswordField";
import { ProblemBox } from "./ProblemBox";
import { errorsAfterEdit, firstWrong, type Errors } from "./rules";
import form from "./form.module.css";
import styles from "./LoginScreen.module.css";

const WRONG_DETAILS = "Email or password is incorrect. Check both and try again.";
const OFFLINE = "You’re offline. Nothing was sent.";
const SERVER_TROUBLE = "Something went wrong on our side. Try again shortly.";
const PROBLEM_ID = "login-problem";

const fieldId = (field: LoginField) => `login-${field}`;

/**
 * Log in (specs/auth.md 5).
 * `next`: the page to return to afterwards, already checked by the server page (app/next-path.ts).
 */
export function LoginScreen({ next }: { next: string | null }) {
  const router = useRouter();
  // Set by Log out on the profile. The page is rendered per request, so this is known on the server too.
  const justLoggedOut = useSearchParams().has(LOGGED_OUT_PARAM);
  const [values, setValues] = useState<LoginValues>({ email: "", password: "" });
  const [errors, setErrors] = useState<Errors<LoginField>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const focusLater = useFocusLater();

  function set(field: LoginField, value: string) {
    const nextValues = { ...values, [field]: value };
    setValues(nextValues);
    setErrors((shown) => errorsAfterEdit(shown, field, checkLogin(nextValues)));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;

    const found = checkLogin(values);
    const first = firstWrong(found, LOGIN_FIELDS);
    if (first) {
      setErrors(found);
      setProblem(null);
      focusLater(fieldId(first));
      return;
    }

    setSending(true);
    setProblem(null);
    try {
      await login(values.email.trim(), values.password);
      // The next page is rendered on the server per request, so it sees the new session cookie.
      router.replace(next ?? "/chat");
    } catch (error) {
      setSending(false);
      const failure = describeFailure(error, navigator.onLine);
      if (failure.kind === "wrongPassword") {
        // Neither field is marked, so the page does not say which was wrong. The password is
        // cleared and focused, ready to type again; the email stays.
        setValues((typed) => ({ ...typed, password: "" }));
        setErrors({});
        setProblem(WRONG_DETAILS);
        focusLater(fieldId("password"));
      } else {
        setProblem(failure.kind === "offline" ? OFFLINE : SERVER_TROUBLE);
        focusLater(PROBLEM_ID);
      }
    }
  }

  return (
    <AccountShell
      width="narrow"
      headerEnd={
        <Link className={buttonClass("pill")} href="/signup">
          Sign up
        </Link>
      }
      eyebrow="Twiggy"
      title="Welcome back"
      lead="Genie remembers your diet, allergies and budget."
    >
      <form method="post" noValidate onSubmit={submit} className={form.form}>
        {(next || justLoggedOut) && (
          <div className={styles.notice}>
            <Notice>{next ? "You are not logged in. Log in and try again." : "You’re logged out."}</Notice>
          </div>
        )}
        {problem && <ProblemBox id={PROBLEM_ID} title={problem} />}
        <div className={form.fields}>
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
            error={errors.email}
          />
          <PasswordField
            id={fieldId("password")}
            label="Password"
            required
            autoComplete="current-password"
            placeholder="Your password"
            value={values.password}
            onChange={(event) => set("password", event.target.value)}
            error={errors.password}
          />
        </div>
        <Button type="submit" size="lg" busy={sending} busyLabel="Logging in…" className={`${form.submit} ${styles.submit}`}>
          Log in
        </Button>
        <p className={form.after}>
          New here? <Link href="/signup">Create an account</Link>
        </p>
      </form>
    </AccountShell>
  );
}
