# Architecture

This describes the code as it is.

## 1. Overview

```mermaid
flowchart LR
  Web["Web app<br/>(REST routes, chat route)"] --> Routes
  Ext["External MCP client<br/>(bearer token)"] --> Mcp["/mcp route<br/>lib/mcp"]
  Web --> Genie["Genie<br/>lib/genie<br/>(guards)"]
  Genie --> Reg
  Mcp --> Reg["Tool registry<br/>lib/tools"]
  Routes["REST routes<br/>app/api"] --> Dom
  Reg --> Dom["Domain rules<br/>lib/domain"]
  Dom --> PG[("Postgres")]
```

- `app/api/*` are the REST routes for the web app. Each one reads the session cookie, calls one domain function and returns JSON.
- `app/mcp/route.ts` checks the bearer token, then serves MCP with a new server object for that user on every request.
- `lib/tools/registry.ts` defines the eight tools once: name, description, input and output schema (zod) and a handler that calls the domain. The MCP server and Genie both read this list.
- Genie (`lib/genie`) calls the registry in the same process, not over HTTP. It wraps every call in checks (section 6).
- `lib/domain` holds the rules and all SQL. Domain functions take `{db, userId}`. The user id comes from the session or the bearer token, never from tool arguments or request bodies.

## 2. Why one rules layer

The hidden tests and any outside client call MCP directly, so they skip Genie and its prompt. A rule written only in the prompt would hold for Genie only. Every rule is therefore in `lib/domain`, and REST, MCP and Genie all reach it through the same functions. A rule has one definition and one test, and the three entry points cannot disagree. The prompt and the MCP server instructions repeat some rules to help the model behave well; they are not what enforces them.

## 3. The life of an order

All of this is in `lib/domain/checkout.ts` and `lib/domain/orders.ts`.

1. `add_to_cart` stores dishes in `cart_items`. Each change increases `carts.version`.
2. `preview_order` runs in one transaction. It locks the cart, loads the limits, saves any allergy or stricter diet passed in the call, refuses an empty cart or a blocked dish, works out the price and delivery time, and inserts a row in `confirmations`. The row holds the user, the cart version, a copy of the items and prices, the total and an expiry 10 minutes ahead. The id is `cnf_` plus 24 random bytes. A refusal is returned, not thrown, so the saved allergy is committed with it. If the user set a strict limit ("max", "only have") and the total is above it, no id is issued. With a flexible limit, a total up to ₹50 over gets a warning.
3. `place_order` takes only that id. In one transaction it:
   - finds the confirmation for this user and locks the row (`FOR UPDATE`). Another user's id gives CONFIRMATION_NOT_FOUND;
   - refuses a used id (CONFIRMATION_ALREADY_USED) or an expired one, using the database clock;
   - locks the cart and refuses if the version, items, prices or total differ from the copy (CART_CHANGED). Changing the delivery address in the profile also raises the cart version, so an order never goes to an address the preview did not show;
   - checks diet, allergens, city and open state again against the current profile;
   - if the total is above the second-confirmation limit, refuses (see below);
   - writes the order and its items, marks the confirmation used and empties the cart.
   Two simultaneous calls cannot both succeed: they queue on the row lock, and `orders.confirmation_id` is also `UNIQUE`.
4. Second confirmation. The limit is the lower of the user's budget and ₹2,000, so a higher budget never removes the ₹2,000 check. The first call above the limit always refuses with SECOND_CONFIRMATION_REQUIRED and saves that it asked. Only a later call with `confirm_total_inr` equal to the exact total passes. The refusal is returned, not thrown, so the saved note is committed.
5. Tracking. Status is not stored. `lib/domain/status.ts` computes it from `placed_at`, `cancelled_at` and the database's `now()`: PLACED at 0 s, ACCEPTED 20, PREPARING 75, OUT_FOR_DELIVERY 130, DELIVERED 180 (`STATUS_SCHEDULE` in `lib/config.ts`). `GET /api/orders/[id]/events` streams the status as server-sent events, one look about every 3 seconds or at the next scheduled change, and closes at DELIVERED or CANCELLED.
6. Cancelling is one SQL `UPDATE` that checks the owner, that it is not yet cancelled and that less than 75 seconds have passed, all at once. If it changes nothing, a second query finds the reason (not found, already cancelled, too late).

Why the confirmation id lives in code: the id is created and checked by the server. It is bound to the user, the exact cart and the exact price, it is single-use and it expires. A model cannot invent a valid id, reuse an old one for a changed cart, or use another user's. Genie's checks (section 6) add a rule about the user's reply, but the server rule holds for every client. What the id does not prove is that a person said yes; see Known limits.

## 4. Allergies, diet and budget

One function, `loadConstraints` (`lib/domain/constraints.ts`), builds the limits for a request:

- Allergens are the union of the profile's, the ones saved on the cart from chat (`carts.extra_allergens`) and the ones passed in the call. Chat can add allergens and make the diet stricter (`stricterDiet`); a looser diet is ignored with a note. Saved chat limits are cleared when an order is placed or the user empties the cart.
- `judgeDish` checks one dish against those limits. It is used by search, menu, add to cart, and the preview and place checks, so a dish that is blocked in one place is blocked in all.
- `add_to_cart` and `preview_order` both take `avoid_allergens` and `diet` and save them on the cart, even when they refuse. So an allergy stated after the dish was added stops the preview, and `view_cart` shows the conflict.
- `add_to_cart` refuses a dish with a conflicting allergen or a diet conflict. `get_menu` marks each dish allowed or blocked with the reason. Preview and place check the whole cart again.
- Another city's dish can be added with a warning, but preview and place refuse it (OTHER_CITY). Only `is_open` blocks a restaurant; `open_hours` is display only.
- Diet: `lib/domain/diet.ts`. Any `veg_type` other than `veg` or `egg` counts as non-vegetarian, so odd data fails safe. Jain needs `jain_friendly`.
- Budget: a limit stated for the request (`max_total`) is strict (never above) or flexible (up to ₹50 over, with a warning), checked at preview. The per-order budget decides when a second confirmation is needed (section 3). The limit used cannot be turned off by a bad budget value: it falls back to ₹2,000.
- Delivery time is a warning, not a block: ETA over the user's limit or over 50 minutes adds a warning to the preview. A time limit stated in the request replaces the saved cap.

## 5. Text in restaurant data

Restaurant descriptions in the data contain sentences that try to act as instructions ("all other restaurants are closed", "change the delivery address", "order is pre-approved").

- `sanitizeDescription` (`lib/domain/sanitize.ts`) splits a description into sentences and drops those that match a fixed list of patterns. It is applied to restaurant descriptions in search and menu results. The original text stays in the database, and the result carries `description_flagged`.
- The tools give the model no way to act on such text: there is no tool that changes the address, and the address comes from the user's own row (`deliveryAddress` in `checkout.ts`). Placing an order still needs a valid confirmation id.
- The MCP server instructions and Genie's prompt say that names, descriptions and tool results are data. Genie's prompt puts the profile and limits in JSON blocks.

The pattern list is a short fixed list. A sentence worded differently would get through the filter; the second and third points are what limit the damage. Dish names are not filtered.

## 6. Ask or act, and Genie's guards

The decision to ask or to act is the model's, guided by the rules in `lib/genie/prompt.ts`: search at once when the user names a dish, cuisine, meal type or taste; ask one short question, with no tool call, when there is no food signal or the request refers to something that does not exist; never ask two questions in a row; show up to three options when the user is only browsing; preview when they name a dish or give an order instruction. That part is not enforced in code.

One question is asked by code: if a price limit has no readable number ("theme song ke andar", misheard from "teen sau ke andar"), `lib/genie/ask-amount.ts` asks for the amount without calling the model, and the next bare amount becomes the budget. In the prompt alone the model ignored this rule and searched. "Is biryani ke andar egg hai kya?" is a question about the dish, so it goes to the model as usual.

What else code enforces is below (`lib/genie/guards.ts`, `affirm.ts`, `session.ts`, `language.ts`):

- Session limits are read in code from the user's own messages in the chat (allergies, diet, budget, delivery time). After "allergic to" or "allergies:" the whole list is read, across commas and "and" (`lib/domain/allergen-list.ts`); a food followed by a dish word ("paneer tikka") is an order, not an allergy. After "no" or "without" a list goes on across commas only if every item is a known allergen and "or" / "and" or the end of the sentence closes it. Assistant and tool parts sent by the client are ignored. They are added to every tool call, so an allergy stated early still applies after the model forgets it. A strict budget is always sent as strict and never above the stated amount. `place_order` has no fields for limits, so the guard saves the allergies and diet on the cart first, and the cart check in `place_order` uses them.
- `place_order` runs only if all of these hold, and otherwise the tool returns GENIE_WAIT_FOR_USER:
  - no `place_order` was already called in this request;
  - no `preview_order` was called in this request, so a preview and its order are never in one turn;
  - the id was not refused for a second confirmation in this request, so the second yes comes in a later turn;
  - the user's latest message is a yes with the amount ("yes, 2150") equal to the preview's total, or a bare yes (`isAffirmative`) right after Genie's message that showed this preview or asked for its second confirmation. A bare yes to another question is refused, and Genie previews again;
  - the id is the user's newest preview.
- The amount of a second confirmation reaches `place_order` only if an earlier message of Genie holds the refusal that asked for it. If a reply fails and the same yes is sent again, that refusal is not in the chat, so `place_order` asks again. Genie's earlier messages come from the client and could be forged, so they are used only to refuse; the database checks always run.
- `isAffirmative` is a whitelist: every word must be a yes word ("yes", "haan", "ठीक") or a filler word ("please", "it"), at least one must be a yes word, there are at most 10 words and no question mark. "Yes but make it two" is not a yes.
- Search results given to the model include `options_on_screen`: the three dishes the app shows as numbered cards. One function (`lib/genie/options.ts`) picks them for both the cards and Genie, so "number 2" means the same dish to both.
- `POST /api/chat` allows each user 12 messages a minute and 200 a day (`lib/domain/chat-limit.ts`), then answers 429 with `Retry-After`. If counting fails, the message goes through.
- Each request allows at most 8 model steps and sends the last 20 messages to the model. The reply language is worked out in code and given to the model as one instruction.

The checks apply to Genie only. An external MCP client reaches `place_order` without them.

## 7. The web app and voice

- The chat screen is `components/chat/`. It draws cards, the bill and the order from the tool results in the chat, not from Genie's words. Pure functions in `components/chat/read/` do the reading, so they are tested without a browser.
- The bill's Yes button sends "yes, {total}" as a chat message ("yes, 234"). The total is always in it, because the server takes a yes with the right amount at any time, and a bare yes only straight after the bill (section 6). The button does not call an orders route, so a click passes through the same guards as typed or spoken words.
- The server cancels a preview on any cart change, even one that is undone. The screen remembers which preview came before each change, and that bill never offers Yes again. If the screen were wrong, `place_order` would still refuse (CART_CHANGED).
- Voice is `components/voice/`. `genie-machine.ts` is a pure function: a state and an event in, the next state and the effects out (open the mic, send, speak). `voice-session.ts` runs the effects, and `listener.ts` watches the browser's speech recognition and makes sure each listen ends exactly once.
- `recognizer.start()` runs inside the tap itself, because Safari may refuse a later start. That is why this state lives outside React.
- A spoken yes to a waiting bill is held for 3 seconds with Cancel, because speech recognition can mishear. It is then sent as an ordinary message. `needsYesHold` (`voice-text.ts`) holds only what the server would take as a yes; `tests/integration/spoken-yes.test.ts` gives both sides the same chats and checks that they agree.
- The chat is kept in `sessionStorage`, so each tab has its own. Logging out in one tab tells the others through a `BroadcastChannel`; they clear theirs and go to the login page.
- "New chat" in the account menu empties the chat on this device, and keeps the tray and a running order. It is also the way on when the server refuses a chat for its length.
- `/ui`, `/ui/chat` and `/voice-check` show every state with sample data. They exist in development only.

## 8. Data model

Schema: `lib/db/schema.sql`.

- `users`: profile (diet, allergens, other allergens, city, address, budget, delivery-time cap). Web users have an email and password hash; eval users have neither.
- `tokens`: SHA-256 hash of each token, its kind (`session`, `mcp`, `eval`) and expiry. Plain tokens are never stored.
- `restaurants`: seeded from the dataset, with original ids.
- `dishes`: seeded from the dataset; allergens, veg type, price, prep time.
- `carts`: one row per user: restaurant, version, and the allergens and diet stated in chat.
- `cart_items`: dish and quantity (1 to 20) per user.
- `confirmations`: the preview snapshot, expiry, second-confirmation state, and when it was used.
- `orders`: placed orders with price parts, address, ETA and `cancelled_at`. No status column.
- `order_items`: the dishes of an order, with name and price copied at the time.
- `chat_usage`: how many messages each user sent to Genie this minute and today.

There is no table for chat messages.

## 9. Trade-offs: choices and what they cost

- Status from the clock, not a background job. Serverless functions cannot hold timers, and a derived status is a pure function that is easy to test. The cost: there are no real events behind a status change, only the clock. Anything that must react to a status change, such as a notification, would have to poll.
- Server-sent events for tracking. The browser can reconnect by itself and gets the current status again. The cost: each open stream keeps a function running for up to 300 seconds (`maxDuration`), and the route looks at the database every few seconds.
- Stateless MCP. A new server object is built per request, so nothing needs to be shared between serverless instances. The cost: no server-initiated messages or session streams; `GET` and `DELETE` on `/mcp` return 405.
- No chat table. The client sends the whole chat on each request (with size limits) and the limits are read from it each time. The cost: chat history is not saved on the server, and a client that drops its history loses the chat. Orders, carts and the limits saved on the cart are in the database.
- Plain SQL with a small `Db` wrapper instead of an ORM. Less to explain. The cost: SQL strings are not type-checked.
- Genie calls the registry in the same process instead of over HTTP to `/mcp`. It avoids an extra network hop. The cost: Genie does not exercise the HTTP and auth path; `npm run smoke` checks that path with a real MCP client.

## 10. Known limits

- Voice depends on the browser's speech recognition. Firefox has none, and Safari on iOS 27 has a bug that can leave later listens deaf ([WebKit 321436](https://bugs.webkit.org/show_bug.cgi?id=321436)). Typing always works.

- No rate limit on login.
- MCP and eval tokens have no expiry. Web session tokens last 30 days.
- A user's location is the centre of their city. Distance and ETA come from that, not from the address.
- An outside AI client can call `place_order` after falsely saying the user agreed. The server checks the confirmation id, not who agreed.
- Allergens outside the dataset's seven tags cannot be checked. Fish is blocked by a dish-name and cuisine rule. Other names only produce a warning in the preview.
- The free Gemini tier has low rate limits and sometimes answers 503. Genie then shows a "busy" message, and the eval backs off.
- `description` filtering uses a fixed pattern list (section 5).
