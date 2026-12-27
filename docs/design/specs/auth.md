# Spec: sign-up and log-in

Status: final for build, 23 Dec 2026. Updated 24 Dec 2026 after design QA of the build. Routes `/signup` and `/login` (task T14). Preview: `docs/design/previews/account.html` (sign-up, log-in, error state). Tokens and components: `system.md`.
API: `POST /api/auth/signup`, `POST /api/auth/login` (`app/api/auth/*`, `lib/domain/users.ts`, `lib/domain/auth.ts`).

## 1. Goal

A new user gets to their first order in under a minute, and Genie knows their diet, allergies, city, budget and time limit from the start. Sign-up is a few short questions, not a form. The first thing they see is the first question, "What do you eat?".

## 2. Layout

| Width | Layout |
|---|---|
| > 900 | Header 60px: logo, and "Log in" (or "Sign up") as a `pill` on the right. Below, two columns: a 440px panel (`--surface`, right border) that stays in place, and the form column (`--bg`, padding 48px 32px, content max 600px). The panel holds the eyebrow "NEW HERE", the title "FIVE QUICK QUESTIONS" (56px display), one line "Genie keeps to these on every order. Change them any time in your profile.", a short list that says why each question is asked, and the small genie, arms folded, at the bottom. |
| ≤ 900 | One column. The panel becomes a heading block at the top (title 40px, no genie). Form padding 24px 16px. The submit button is full width. |

Each question is a `fieldset`. Its `legend` is set as a heading: the number in mono ("01") and the question in 30px display ("WHAT DO YOU EAT?"). Questions are separated by 40px and a 1px `--line`.

## 3. The questions and their fields

| # | Question | Fields | Sent as | Rules (from `lib/domain/users.ts`, `lib/config.ts`) |
|---|---|---|---|---|
| 01 | What do you eat? | One choice, chips: **Veg**, **Egg too**, **Non-veg**, **Jain**, **Vegan** | `diet`: `veg`, `eggetarian`, `nonveg`, `jain`, `vegan` | Required. "Vegan" is saved as veg with dairy and egg added to allergies; the help under it says so |
| 02 | Any allergies? | Many choices, chips: Peanut, Tree nuts, Dairy, Gluten, Soy, Egg, Shellfish. Then "Something else?" text input | `allergens`: list of tags (`peanut`, `tree_nut`, `dairy`, `gluten`, `soy`, `egg`, `shellfish`) plus the typed words | Optional. Up to 30 entries, 200 characters each. Help under the text box: "Genie can't check words it doesn't know against menus, so it will warn you instead." |
| 03 | Where do we deliver? | City (`select`, required): Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune. Address (text, optional): "Flat, street, area" | `city`, `address_line` | Address up to 300 characters. Help: "Delivery times are measured from the city centre." |
| 04 | How much, how fast? | Budget per order (₹ prefix, **prefilled 2000**). Delivery time limit (min suffix, **prefilled 30**) with a checkbox "No time limit" | `budget_inr`, `eta_cap_minutes` (`null` for no limit) | Budget whole rupees 1 to 1,00,000. Time 1 to 240. Help: "Genie asks you to confirm the exact amount for any order above this or above ₹2,000." |
| 05 | Your account | Name (optional), Email, Password with a Show/Hide button | `name`, `email`, `password` | Name up to 100. Valid email up to 254. Password 8 to 200 characters |

Food notes are not asked here; they are in the profile.

Submit: `primary lg` "Create account", full width on phones, 320px on wide screens. Under it: "Already have an account? Log in" (link). On success (201) go to `/chat`, where Genie greets the user by first name.

## 4. States

| State | What shows |
|---|---|
| Default | Budget 2000 and time 30 filled in; nothing else chosen |
| Choice chip selected | Lime fill, ink text, check icon before the word |
| Field focus, hover | System input and chip states |
| Field error (on blur or submit) | Border 1.5px `--danger`, message under the field with the alert icon, `aria-invalid` |
| Submit with errors | A `box` notice at the top of the form, `role="alert"`: "Fix 2 things before we can create your account." with a link to each field; focus moves to the notice |
| Submitting | "Creating account…", disabled, `aria-busy` |
| Email taken (409) | On the email field: "An account with this email already exists." and a link "Log in instead" |
| Server refused a field (400) | That field's own message from the table below (`components/account/rules.ts` has one for every field). The server's text is not shown, because it names API fields ("eta_cap_minutes must be…") |
| Server error (500) | Box notice: "Something went wrong on our side. Try again shortly." Fields keep their values |
| Offline | Box notice: "You're offline. Nothing was sent." |

Client messages, matching the server rules:

| Field | Message |
|---|---|
| Diet missing | "Choose what you eat." |
| City missing | "Choose your city." |
| Budget | "Enter a whole number of rupees from 1 to 1,00,000." |
| Time limit | "Enter a whole number of minutes from 1 to 240, or tick No time limit." |
| Email | "Enter an email address like name@example.com." |
| Password | "Use at least 8 characters." |

## 5. Log in

One column, the same header and panel (title "WELCOME BACK"). Fields: Email, Password (with Show). `primary lg` "Log in". Under it: "New here? Create an account".

| State | What shows |
|---|---|
| Wrong email or password (401) | Box notice at the top, `role="alert"`: "Email or password is incorrect. Check both and try again." Neither field is marked, so the page does not say which was wrong. The password is cleared, the email kept |
| Logging in | "Logging in…", disabled |
| Came from a protected page | Notice above the form: "You are not logged in. Log in and try again." After login, return to `next` |
| Just logged out | Notice: "You're logged out." |

## 6. Motion

None beyond the system: focus rings and chip state change instantly. The notice appears without animation so it is read at once.

## 7. Accessibility

- Every field has a visible `label`; help and error text are tied with `aria-describedby`. Required fields say "(required)" in the label for screen readers only; optional ones say "optional" visibly.
- Diet is a `radiogroup` of real radio inputs styled as chips; allergies are real checkboxes. Arrow keys move within the diet group.
- `autocomplete`: `email`, `new-password` / `current-password`, `name`, `street-address`; `inputmode="numeric"` on budget and time.
- Show/Hide password is a `button` with `aria-pressed`, and the label changes to "Hide".
- Targets 44px or more; works at 320px and at 200% zoom.

## 8. Intent

Must survive: questions, not a wall of fields; diet and allergies first; budget 2000 and time 30 prefilled; errors in words next to the field. Flexible: one page versus one question per step (one page is the default because it is cheaper and keeps everything visible), the panel content.
