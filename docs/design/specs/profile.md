# Spec: profile

Status: final for build, 23 Dec 2026. Updated 24 Dec 2026 after design QA of the build; this screen was reviewed from its code only. Route `/profile` (task T14). Preview: `docs/design/previews/account.html` (profile, with a token just created). Tokens and components: `system.md`.
API: `GET` and `PATCH /api/profile`, `POST /api/profile/mcp-token`, `POST /api/auth/logout` (`lib/domain/users.ts`, `lib/domain/auth.ts`).

## 1. Goal

The user checks or changes what Genie keeps to, connects another app through MCP, or logs out. The first thing they notice is their food rules: diet and allergies.

## 2. Layout

Same shell as sign-up (`specs/auth.md` 2): header with the address pill and "Back to chat"; a 440px panel on wide screens with the title "YOUR PROFILE" and the line "Genie keeps to these on every order."; the content column, max 640px. On phones, one column.

Sections, each a `form` region with an `h2` in 30px display:

| Section | Fields | API field | Notes |
|---|---|---|---|
| YOUR FOOD | Diet (radio chips, as sign-up); Allergies (checkbox chips + "Something else?"); Food notes (textarea, optional, 500 characters, "For example: less oil, no mushrooms") | `diet`, `allergens`, `food_notes` | Allergies are always sent as the whole list; an empty list clears them (`null` is refused by the server) |
| DELIVERY | City (select), Address | `city`, `address_line` | Help: "Changing the city changes which restaurants Genie can use." |
| LIMITS | Budget per order (₹), Delivery time limit (min) + "No time limit" | `budget_inr`, `eta_cap_minutes` | Same rules and messages as sign-up |
| ACCOUNT | Name (editable); Email (read-only text, not a field) | `name` | "Email can't be changed here." |
| USE TWIGGY FROM ANOTHER APP | MCP endpoint, token | — | 2.1 |
| Log out | `secondary md` button "Log out" | `POST /api/auth/logout` | Goes to `/login` with "You're logged out." |

Saving: the sections share one save bar. When anything changes, a bar appears at the bottom (sticky, `--surface-2`, top border `--line-strong`, padding 12px 32px, 12px 16px on phones; it spans the whole content column, while the sections stay 640px wide): "Unsaved changes" · `quiet` "Discard" · `primary md` "Save changes". It sends only the changed fields with `PATCH`. On success the bar shows "Saved" with a check for 3 s, then hides; the header chips update.

### 2.1 MCP token (shown once)

- Endpoint shown as read-only mono text with Copy: `https://{host}/mcp`, and the header to use: `Authorization: Bearer <token>`.
- Before a token exists on this page: text "Connect an MCP client (for example Claude Desktop) to order through Twiggy with your profile." and a `secondary md` button "Create a token".
- After `POST /api/profile/mcp-token` (201): the token appears in a read-only mono box (`--surface-2`, 14px, wraps anywhere) with a `secondary sm` "Copy" button (label "Copied" for 2 s, announced). Under it, a notice in `--text` with the alert icon: "This is the only time you'll see this token. Copy it now. If you lose it, create a new one."
- The token is held only in page memory. Leaving or reloading the page removes it; it is never shown again.
- Pressing "Create a token" again shows "Your earlier tokens keep working. Create another?" with "Create another" and "Cancel".

## 3. States

| State | What shows |
|---|---|
| Loading | Section headings with grey 16px bars where values will be; no spinner |
| Load failed | Box notice: "Couldn't load your profile. Try again." with a Try again button |
| Not logged in | Go to `/login?next=/profile` |
| Field error | As sign-up (`specs/auth.md` 4) |
| Saving | "Saving…" on the button, the bar's buttons disabled |
| Save failed (400) | The field's own message (`specs/auth.md` 4) under the field; the bar stays and says "Nothing was saved. Fix 1 thing, then save again." |
| Save failed (other) | The bar says why and whether anything was saved: offline, logged out (with "Log in again"), no answer, or a server error. Everything typed stays |
| Creating token | "Creating…" |
| Token failed | Inline notice under the button: "Couldn't create a token. Try again." |
| Copy blocked by the browser | The token text is selected so it can be copied by hand; notice "Select the token and copy it." |
| Leaving with unsaved changes | The browser's own leave-page prompt (`beforeunload`) |

## 4. Motion

The save bar slides up 200ms `--settle`; reduced motion: it appears at once.

## 5. Accessibility

- Each section is a `section` with an `h2`; the save bar is a `region` named "Unsaved changes"; "Saved" is announced through `role="status"`.
- The token box is a read-only `textarea` (so it can be selected by keyboard) labelled "Your MCP token". Copy is a button with `aria-describedby` the warning.
- Same field rules as sign-up.

## 6. Intent

Must survive: food rules first; the token shown once, with Copy and the warning; one clear Save. Flexible: per-section saving instead of one bar, if that is cheaper.
