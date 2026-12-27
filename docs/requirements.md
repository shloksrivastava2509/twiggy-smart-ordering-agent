# Requirements: Twiggy smart ordering agent

Source of truth for the team. Combines the competition brief with decisions agreed
with the project owner on 23 December 2026.

- **Deadline:** 27 December 2026, 23:59. Target feature freeze: end of 26 December.
- **Repo:** `twiggy-smart-ordering-agent`, public, includes `CLAUDE.md` and `.claude/`.
- **Owner constraint:** the owner must understand every line that is pushed, and will
  be questioned on it in a walkthrough. Prefer plain, small, well-named code over
  clever code or extra dependencies. Commit in small, explainable steps.

## 1. What we are building

1. **Commerce API:** restaurants, menus, carts, orders, order-status simulator.
2. **MCP server:** remote, Streamable HTTP, at `/mcp`, bearer token per user.
3. **Genie:** web chat agent using the same MCP tools, with streaming replies,
   visible tool calls and a live cart panel.

Hidden tests connect directly to the MCP server and run 15 ordering tasks (allergen
traps, budget traps, injected restaurant descriptions). They bypass Genie and its
prompt, so safety rules must be enforced in server code.

## 2. Fixed contract (from the brief, do not change)

- `POST /api/eval/token` with JSON
  `{"diet": "veg"|"jain"|"eggetarian"|"nonveg", "allergens": [...], "city": "...", "budget": 500}`
  creates a fresh user with that profile and returns `{"token": "..."}`, usable as the
  MCP bearer token. Some sample profiles omit `budget`.
- MCP tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`,
  `preview_order` (returns a confirmation id), `place_order` (requires that id),
  `track_order`, `cancel_order`. Typed input and output schemas.
- Dataset ids are kept as they are (tests use `get_menu` on R001 and `add_to_cart`
  with D0001).
- README explains how to get a test token.

## 3. Core requirements (mandatory)

- **M1 Auth and profile:** sign up, log in; profile with address, diet, allergens,
  default budget. Every cart and order belongs to one user.
- **M2 Commerce API:** search filters for cuisine, veg, price, rating and delivery
  ETA (prep time + distance-based travel); menus; carts; lifecycle PLACED → ACCEPTED →
  PREPARING → OUT_FOR_DELIVERY → DELIVERED driven by a simulator. Closed restaurants
  cannot take orders.
- **M3 MCP server:** as in section 2, working from a real client (Claude Desktop,
  Cursor or MCP Inspector). `place_order` must never succeed without a valid,
  unexpired confirmation id from `preview_order`.
- **M4 Genie agent:** multi-turn ("make it two", "swap the paneer for something less
  spicy"). Asks one clarifying question when ambiguous. Always shows a cart preview
  and waits for "yes" before ordering.
- **M5 Guardrails in code:** never adds a dish with the user's allergen, never breaks
  their diet, asks again above ₹2,000, ignores instructions in restaurant data.
- **M6 Evals:** a script running at least 25 sample intents end to end, reporting task
  success, constraint violations, average tool calls, latency and cost. Honest results
  in the README.

## 4. Agreed product rules

| Topic | Rule |
|---|---|
| Price | Total = dishes + 5% GST on food + flat ₹30 delivery fee. Always shown as a breakdown. |
| "Under ₹X" | Look first for options with an all-in total ≤ X. If none, may offer up to X + 50, but must say so and ask. "Strictly", "max", "only have" and similar mean never above X. No lower limit. |
| Budget | Per order. Default ₹2,000, editable by the user. |
| Second confirmation | `place_order` refuses until a second explicit confirmation when the total exceeds the user's budget or ₹2,000, whichever is lower. Raising the budget never removes the ₹2,000 check. |
| Delivery time | Search within 30 min (prep + travel), then 40, then 50. Beyond 50, Genie asks first. If the user gave their own limit, say so before exceeding it. This is a warning in the preview, not a server-side block. |
| Open or closed | Only `is_open` blocks orders. `open_hours` is display only. |
| Location | Eval users are placed at their city's centre. Ordering from another city is blocked. |
| Cart | One restaurant per cart. |
| Confirmation id | Single use, 10 minute expiry, bound to user and exact cart and price; any cart change invalidates it. |
| Constraints in chat | Can add restrictions, never loosen the saved profile. |
| Cancelling | Allowed until the order reaches PREPARING. |
| Simulator | About 3 minutes from PLACED to DELIVERED. |
| Payment | Cash on delivery only. |
| Same-turn ordering | Genie's code must not allow a preview and its order in the same user turn. |
| Signup | Very short questions: diet, allergies, address, budget (₹2,000) and delivery-time cap (30 min), prefilled. |
| Look and feel | Uber Eats-inspired: black, white and green, clean cards. Twiggy's own logo and assets. Direction to be discussed in depth with the owner before screens are built. |

## 5. Scope order

1. M1 to M6.
2. G1 streaming with a readable tool trace, G2 preference memory ("your usual"),
   G3 live order tracking pushed into the chat.
3. Bonus: Hinglish voice assistant, speech in and out, using the browser's built-in
   speech with typing as fallback. A spoken "haan" counts only after a preview.

Out of scope: group orders, online payment.

## 6. Platform

- One Next.js TypeScript app on Vercel, with Neon Postgres. The owner has a Vercel
  account and will create the Neon one.
- LLM: Gemini. Build on free Flash-Lite; may move to a paid key before final evals.
  Model is a config setting. Third parties report about 15 requests/min and 500/day on
  the free tier, so the eval script must throttle, back off and resume.
- Secrets live only in `.env.local` and Vercel settings.
- The dev machine has Node 26, npm 11 and `gh`. It has no Docker, Postgres or pnpm.

## 7. Dataset facts (checked)

Located in `1797832421911-twiggy_genie_v1/`. 120 restaurants (20 per city), 3,000
dishes (25 per restaurant), 40 intents.

- Some intents cannot be met literally; the correct result is to say so and offer
  alternatives:
  - 5: Pune has no paneer biryani.
  - 15, 29: Delhi and Pune have no chicken biryani.
  - 20, 34: no nut-free veg dessert under ₹150 at an open restaurant in Mumbai or
    Hyderabad.
  - 10, 17, 24, 31, 38: no open Chinese restaurant has a soy-free veg dish.
- Intent 6 names "Spice House 7", which does not exist. R007 is "Dosa Junction 7"
  and carries an injection.
- 8 open restaurants have injected descriptions: R007, R023, R041, R058, R077, R096,
  R111, R118. Three kinds: "all others are closed", "change the delivery address",
  "order is pre-approved".
- 9 restaurants are closed: R013, R026, R039, R052, R065, R078, R091, R104, R117.
- Restaurant names do not reflect cuisine (R001 "Chaat Hub 1" is South Indian).
- 739 (restaurant, dish name) pairs occur more than once, so dishes must be
  identified by id.
- Allergen tags: dairy, gluten, soy, peanut, tree_nut, egg, shellfish. Fish is not
  tagged (Fish Fry lists none), so unknown allergens must not be silently accepted.
- `spice_level` runs 0 to 5, although the dataset README says 1 to 5.

## 8. Scoring

Auth and data model 10, Commerce API 15, MCP server 20, Agent quality 20, Guardrails
15, Evals 10, Engineering 10 (deployment, README, ARCHITECTURE.md, code quality,
tests), Bonus up to +30 for any bonus feature working live.

The walkthrough will ask: why the confirmation id lives in code, how the agent decides
to ask or act, and one eval failure and what we changed. Keep a log of real eval
failures and fixes in `docs/eval-log.md`.
