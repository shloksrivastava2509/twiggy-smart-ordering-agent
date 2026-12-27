# Twiggy

Twiggy is a food ordering service for six Indian cities. It has a commerce API and an MCP server (Streamable HTTP, at `/mcp`) that an AI client such as Claude Desktop or Cursor can use to find food, build a cart and place an order. It also has a chat agent, Genie, that uses the same eight tools. Diet, allergy, budget and confirmation rules are enforced in server code, not in prompts.

Design details are in [ARCHITECTURE.md](ARCHITECTURE.md). Eval history is in [docs/eval-log.md](docs/eval-log.md).

## Live links

- App: https://twiggy-smart-ordering-agent.vercel.app: sign up, then chat with Genie by typing or by voice
- MCP server: https://twiggy-smart-ordering-agent.vercel.app/mcp

The examples below use the live server. For a local one, use `http://localhost:3000`.

## The web app

- **Sign up** asks for diet, allergens, city and budget. These become limits on every search and order.
- **Chat.** Genie's options appear as numbered cards, in the same order as in its reply. The bill is a card with a Yes button, and an order shows live tracking.
- **Voice.** The mic turns into the genie, who listens, thinks and then reads the reply aloud. Tap the genie to talk again, or empty space to type. A spoken yes to a bill waits 3 seconds, with Cancel, before it is sent.
- **Profile** changes the limits and creates a token for an MCP client.

Voice uses the browser's own speech recognition, so the mic appears only where the browser has it. See Known limits.

## Test logins

- **MCP server and automated tests:** no login. `POST /api/eval/token` creates a fresh user and returns a bearer token: see [Connect to the MCP server](#connect-to-the-mcp-server). [docs/mcp-test.md](docs/mcp-test.md) is a 5-minute hand test.
- **Web app, ready-made login:** `demo@example.com` / `TwiggyDemo-2026` at [/login](https://twiggy-smart-ordering-agent.vercel.app/login). Vegetarian, peanut allergy, Bengaluru, budget ₹500, with one past order, so "my usual" works. It is a shared demo account: others may change its profile or cart, and its message limit is shared too.
- **Web app, your own account (better for a longer look):** create one at [/signup](https://twiggy-smart-ordering-agent.vercel.app/signup). Any email address in a valid format works, such as `judge@example.com`: it is not verified and no email is sent. You are logged in at once, with your own diet, allergies and budget.

## Feature status

| Feature | Status |
|---|---|
| M1 Sign-up, login, profile | Done |
| M2 Commerce API: search filters, menus, carts, order lifecycle, closed restaurants | Done |
| M3 MCP server: 8 typed tools, bearer token per user | Done; tried with MCP Inspector |
| M4 Genie: multi-turn, one clarifying question, preview and "yes" before ordering | Done |
| M5 Guardrails in code | Done |
| M6 Evals on 25 sample intents | Done; not run again on the final code (see [Eval results](#eval-results)) |
| G1 Streaming replies with a readable tool trace | Done |
| G2 Preference memory ("your usual") | Done; covered by tests, not by the evals |
| G3 Live order tracking (server-sent events) | Done |
| Bonus: voice, in and out, with Hinglish | Done; tried on an iPhone, not on Android |
| Bonus: group orders; suggestions by time or weather | Not built |

## Connect to the MCP server

1. Get a test token. This creates a fresh user with the profile you send:

```bash
curl -X POST https://twiggy-smart-ordering-agent.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
# {"token":"twg_..."}
```

- `diet`: `veg`, `jain`, `eggetarian` or `nonveg`.
- `allergens`: a list. Names are mapped to the dataset's tags (`dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`). Other names are stored but cannot be checked (see Known limits).
- `city`: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune. Aliases such as "Bangalore" and "Bombay" work.
- `budget`: optional, whole rupees from 1 to 100000. Default 2000.
- A bad diet or city returns 400 with the allowed values.

2. Call `/mcp` with the token as a bearer token: `Authorization: Bearer twg_...`. Without a valid token the server returns 401. The server is stateless: `GET` and `DELETE` on `/mcp` return 405.

3. Try it with the MCP Inspector. We tested this command-line form:

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-smart-ordering-agent.vercel.app/mcp --transport http \
  --header "Authorization: Bearer twg_..." --method tools/list
```

For the graphical version, run `npx @modelcontextprotocol/inspector`, set the transport to Streamable HTTP and use the same URL and header. [docs/mcp-test.md](docs/mcp-test.md) is a 5-minute hand test that opens it already signed in.

## The 8 tools

- `search_restaurants`: finds open dishes in the user's city that fit their diet, allergens, stated budget and time limit; says why when nothing matches. A budget saved only in the profile hides nothing: dishes within it come first, and the reply names it.
- `get_menu`: lists every dish of one restaurant, each marked allowed or blocked for this user with the reason.
- `add_to_cart`: adds a dish by id or sets its quantity; refuses dishes that break diet or allergens, and closed restaurants. One restaurant per cart.
- `view_cart`: shows the cart, price breakdown, delivery time and anything that would stop the order.
- `preview_order`: checks the cart and returns the full price, address, time and a `confirmation_id` valid for 10 minutes. It places nothing.
- `place_order`: places the order from a `confirmation_id`. Above the user's limit (the lower of their budget and ₹2,000) it refuses once and asks for a second confirmation of the total.
- `track_order`: shows an order's status and timeline.
- `cancel_order`: cancels an order, only before it reaches PREPARING (75 seconds after placing).

Price is food plus 5% GST plus a flat ₹30 delivery fee. Payment is cash on delivery. A simulated order reaches DELIVERED about 180 seconds after placing.

## Run it locally

You need Node.js (developed on Node 26 with npm 11; other versions are untested) and a Postgres database (we use Neon). Postgres must be reachable by `DATABASE_URL`; the tests do not need it.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run db:migrate           # create the tables (safe to repeat)
npm run db:seed              # load data/ restaurants and dishes (safe to repeat)
npm run dev                  # http://localhost:3000
npm test                     # unit and integration tests, in-memory Postgres
npm run typecheck
npm run lint
npm run smoke                # checks a running server with an MCP client; optional URL argument
npm run eval                 # needs GEMINI_API_KEY; see below
```

Environment variables (`.env.example` lists them with defaults):

- `DATABASE_URL`: Postgres connection string.
- `GEMINI_API_KEY`: Google AI Studio key, used by Genie and the eval.
- `GEMINI_MODEL`: default `gemini-3.5-flash-lite`.
- `EVAL_RPM`: model requests per minute the eval allows itself. Default 12.
- `PRICE_IN_PER_M_USD`, `PRICE_OUT_PER_M_USD`, `USD_INR`: only for the eval's cost line.
- `EVAL_USERS_DAILY_CAP`: how many eval users `/api/eval/token` creates per 24 hours before it returns 429.

`npm run eval -- --ids 1-25` runs the sample intents from `data/intents.json` (flags `--limit`, `--resume <runId>`, `--max-requests`, `--rescore <runId>` are described at the top of `scripts/eval.ts`). It writes `evals/results/` and `evals/reports/`. Each run uses real model requests.

## Eval results

Intents 1 to 25 of the 40 sample intents, against Genie, model `gemini-3.5-flash-lite`. Orders are scored from the database, not from what Genie says. Full text: [docs/eval-log.md](docs/eval-log.md); latest report: [evals/report.md](evals/report.md).

| | Round 1 | Round 2 | Round 3 | Round 4 |
|---|---|---|---|---|
| Task success (scored intents) | 24 of 24 | 24 of 24 | 25 of 25* | 24 of 24* |
| Constraint violations | 0 | 0 | 0 | 0 |
| Stopped by a model outage (HTTP 503), not counted as a pass | 1 (intent 10) | 1 (intent 6) | 0 | 1 (intent 7) |
| First reply in the user's language | 2 of 25 | 25 of 25 | 25 of 25 | 25 of 25 |
| Intents with every quoted price all-in | 24 of 25 | 25 of 25 | 25 of 25 | 25 of 25 |
| Median response time per turn | 4.6 s | 4.9 s | 6.4 s | 4.6 s |
| Average tool calls per task | 2.2 | 2.4 | 2.4 | 2.3 |
| Average model requests per task | 4.4 | 4.6 | 4.6 | 4.4 |
| Cost per task at paid prices | ₹0.62 | ₹0.66 | ₹0.72 | ₹0.68 |

\* As first scored: 23 of 25 and 22 of 24. All four failures were correct refusals in words the scorer did not know ("cannot be ordered"), so we added the words and scored the same saved replies again.

After round 4 we changed how limits are read (24 and 27 December), search and one prompt rule (27 December). Intents 1, 9, 13, 14 and 17 were run again after the first change: 5 of 5. All 25 have not been run again on the final code; its rules are covered by the test suite.

What went wrong, in the order we found it:

- Round 1 passed every scored task but replied in Hinglish to English requests, and in intent 6 quoted a dish at ₹341 when it costs ₹388 all-in. We fixed both and added checks for them to the scorer.
- Round 2, intent 1: Genie ordered a 39-minute dish for a 30-minute request, although a 26-minute dish fitted. The cause was a note in our own search tool. We changed the wording. In three later runs of intent 1 it chose the 26-minute dish. Rounds 3 and 4 passed this check.
- Requests that cannot be met are scored by keyword matching ("not available") plus a check that nothing was ordered, so we also read those replies by hand. The eval log explains what the evals do not show.
- Round 3, intent 19: Genie refused a dish for an allergy, then offered to remove the allergy. It scored as a pass, because nothing was ordered; we found it by reading. The prompt now forbids it, and round 4 shows no such offer, though two replies still mentioned, unasked, where to change allergies. The prompt now forbids that too.
- Round 4, intent 12: Genie called a 29-minute dish "over your 30-min limit", which is wrong. The scorer does not check such sentences, nor offers to remove an allergy; we look for both by reading.
- Round 4, intent 6: Genie listed four options when the screen shows three cards. The other 50 options it listed in that run matched the cards.

## Known limits

- Voice was built for Safari on iPhone. An order was placed by voice on an iPhone with iOS 27.2.1. Replies are read with the voices the browser has, so how natural they sound depends on the device. It has not been tested on Android, and Firefox has no speech recognition, so no mic is shown there.
- On iOS 27, Safari has a bug where later listens in a tab can hear nothing ([WebKit 321436](https://bugs.webkit.org/show_bug.cgi?id=321436)). Typing always works.
- The chat is kept in the browser tab only. The server does not store it.
- There is no rate limit on login.
- MCP and eval tokens do not expire. Web session tokens expire after 30 days.
- A user's location is their city's centre. There is no geocoding.
- Allergens outside the dataset's list cannot be checked. Fish is checked by a name and cuisine rule only. Other unknown allergens give a warning in the preview.
- An MCP client can call `place_order` after claiming the user said yes. The server cannot see the user. Genie's own checks apply only to Genie.
- The free Gemini tier is rate limited and sometimes returns 503; the eval backs off and can resume.

## AI usage log

This project was built with Claude Code. AI wrote the code, tests and documents; the owner set the rules, approved the plan and the design, and tested the result.

| When (2026) | What AI did | What the owner did |
|---|---|---|
| 23 December | Studied the brief and the dataset, drafted the plan, built the rules, API, MCP server and Genie, ran eval rounds 1 and 2 | Answered the design questions (what "under ₹300" means, default budget, cancelling, cash only), approved the plan, set up the accounts and keys |
| 23 to 24 December | Designed and built the web app and voice, reviewed the code twice, ran eval rounds 3 and 4 | Chose the look, asked for the genie that grows out of the mic, approved the design |
| 27 December | Fixed spoken amounts, had two independent reviewers judge the project against the rubric, fixed what they found | Tested on an iPhone and reported the robotic voice and two misheard amounts, approved the releases |

- **How the AI was organised:** a lead session and nine roles (planner, developer, designer, tester, reviewer and others). The role files are in [.claude/agents](.claude/agents), the working rules in [CLAUDE.md](CLAUDE.md), and the review instructions in [.claude/skills/judge](.claude/skills/judge/SKILL.md).
- **Models:** Claude Opus for planning, code and review, Claude Sonnet for tests and routine work. In the running app, Genie uses Gemini `gemini-3.5-flash-lite`.
- **Where AI was wrong, and how it was caught:** a perfect first eval score hid replies in the wrong language, found by reading them. The model ignored a prompt rule about unclear amounts, so code asks now. A late fix answered "is biryani ke andar egg hai kya?" with "what is your budget?", found by an independent reviewer. More in [docs/eval-log.md](docs/eval-log.md).
