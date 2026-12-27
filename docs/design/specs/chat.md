# Spec: chat screen (conversation, trace, picks, bill, tray and cart, tracker)

Status: final for build, 23 Dec 2026. Updated 24 Dec 2026 after design QA of the build. Route `/chat` (task T15). Tokens and shared components: `system.md`. Voice: `specs/genie-voice.md`. Dish card: `specs/dish-tile.md`.
Reference build: `docs/design/previews/genie-demo.html` (same values). Stills: `genie-screens.html`.

## 1. Goal

The user says or types what they want, and gets up to three safe picks, a bill they can trust and a tracked order, without forms. The first thing they notice is Genie's newest answer: on a laptop, the board headline; on a phone, the reply itself.

## 2. Layout

| Width | Layout |
|---|---|
| > 1240 | Header 60px (logo, address pill, profile chips, avatar). Below: chat column 440px (`--surface`, right border) and the board (`--bg`, padding 32px). The dock is at the bottom of the chat column. The tray is sticky at the bottom of the board. |
| 901–1240 | Chat column 380px; header chips hidden; tray shows count and total only, and the count opens the tray panel (4.3). |
| ≤ 900 | One column. The board is hidden; the board headline, picks, bill and tracker are shown **inline in the chat**, under the reply that made them. The dock is sticky at the bottom; the tray becomes a 52px bar inside the dock, above the composer. Header 56px with logo, address and avatar. |

- The bill is two columns when the board is 540px or wider (4.2), whatever the window's width.
- The chat and the board fill the window, with a floor of 520px, so the page itself does not scroll on a short laptop window.
- On phones nothing in the dock may widen the page: the dock clips sideways (`overflow-x: clip`), because the genie passes the right edge while it grows out of the mic.
- The chat log is a `role="log"` list. On a laptop it scrolls inside the column; on a phone the page scrolls.
- The newest reply scrolls into view when it starts (top of the reply 16px under the header), not to the bottom, so a long answer is read from its start.
- On a laptop, each reply that put something on the board ends with a pill: "Picks on the board →", "Bill on the board →". It scrolls the board to that item and moves focus to its heading.

## 3. Components

| Part | Built from | Notes |
|---|---|---|
| User message | New | Right-aligned bubble, `--text` fill, `--ink` 17px 500, radius 16 16 4 16, max 85%. Under it, 12.5px `--muted`: time, plus "Spoken" with a mic icon if it came from voice |
| Genie reply | New | Left, no bubble. "GENIE" label 13px with the logo tile 22px and the time. Text 17px/1.5. `lang` set to the reply's language |
| Trace ("What Genie did") | New | Section 4.1 |
| Applied chips | System chip `fact` | "Veg", "Spice 3+", "No peanut", "Under ₹300 all-in", "Within 30 min" |
| Board headline | New | Eyebrow "GENIE'S PICKS · 12:40 PM", h2 56px display, sub 17px `--muted` |
| Dish card | `specs/dish-tile.md` | |
| Bill | Card | Section 4.2 |
| Tray and cart panel | System tray bar | Section 4.3 |
| Tracker | Card | Section 4.4 |
| Dock | Composer, or the voice stage | `specs/genie-voice.md` |
| Divider | New | Dashed top line, mono label "NEW EXAMPLE" or "ABOUT A MINUTE LATER", used only between sessions |

## 4. Parts in detail

### 4.1 Trace

- A `details` element. The **newest reply's trace is open**; when a newer reply arrives, the older one folds to its `summary`: "What Genie did · 4 steps · 1.2 s" with a chevron.
- Inside: `--bg` box, radius 10. One row per tool call: check icon (or block icon in `--danger`), the plain label 15px 600 ("Searched restaurants in Delhi"), the time in mono 11.5px on the right, the result 14px `--muted` ("21 dishes at 6 restaurants fit"), then the tool call in mono 11.5px `--muted` ("search_restaurants veg_only · min_spice 3"). Rows are separated by a dashed line.
- While Genie works, rows arrive one by one (`up`, 250ms). A row that is still running shows "…" instead of the time.
- Refusals (`CANNOT_CANCEL`, `SECOND_CONFIRMATION_REQUIRED`, allergy blocks) use the block icon and a `--danger` label.

### 4.2 Bill (the preview card)

Two columns (1.2fr | 1fr) when the board is 540px or wider, one column below that and on phones. A window of 901–984px therefore gets one column, with the Yes below the fold; accepted, because the tray says "Waiting for your yes" and a typed or spoken yes works from anywhere.

Only the newest bill is drawn. When a new one arrives, the earlier bill goes; its reply and trace stay in the chat as the record.

Left (`--surface`, padding 24): eyebrow "ORDER PREVIEW · EXPIRES 12:51 PM"; restaurant 40px display (30 on phones); "{cuisine} · arrives in about 24 min"; the item rows (name 600 × qty, the line price right; under it 13px `--muted` "Veg · spice 3/5 · contains gluten, dairy"); Subtotal; GST 5%; Delivery ₹30; Payment "Cash on delivery"; Deliver to "{address}"; fine print "Allergens as listed by the restaurant. If an allergy is severe, tell the restaurant when they call."

Right (`--surface-2`, padding 24): "TOTAL" label; the total in display type (96px from 700px of board, 72 from 540px, 80 in one column on a laptop, 72 on phones); the checks list (check icon + bold word + rest: "**Veg only**, both dishes", "**No peanut** in listed allergens", "**Under ₹300**, ₹31 to spare", "**Within 30 min**, about 24"); then Yes ("YES, PLACE ORDER", `primary lg`), No ("No, change something", `secondary md`), and "You can also type or say 'haan'."

| State | What shows |
|---|---|
| Waiting for a yes | As above. The tray says "Waiting for your yes" |
| Above the limit, first yes | A `box` notice above the checks: "Above your ₹2,000 limit by ₹424. After your yes, Genie asks you to confirm the amount." The Yes button is unchanged |
| Above the limit, second yes | The notice reads "Above your ₹2,000 limit. Confirm the exact amount to place it." The Yes button reads "YES, ₹2,424", and the line under No "Or say “yes, 2424”." |
| Sending | Yes reads "Placing order…", both buttons disabled |
| Placed | Buttons replaced by "Ordered · ord_7k2qx9m4tb" with a check; the tracker follows in the next reply |
| Out of date (tray changed) | **Any cart change cancels the shown bill.** The bill's contents dim to opacity .6 and its total gets a line-through; the notice and its button stay at full strength, because the button is the way forward. The notice replaces the buttons: "The tray changed, so this bill is out of date." with a `secondary` button "Get a new bill" (sends "Show me the bill" to Genie). Matches `CART_CHANGED` |
| Expired (10 min) | Same treatment: "This bill expired at 12:51 pm." + "Get a new bill". Matches `CONFIRMATION_EXPIRED` |
| Refused by a rule | Genie's reply explains; a `box` notice with the refusal's words replaces the buttons, with "Get a new bill" under it |
| New bill refused | The same box, without the button: asking again gives the same answer until the tray or the limit changes |

### 4.3 Tray and cart panel

- **Wide and laptop:** the tray bar (system 2.8) is the cart panel. Each item has a stepper: "−" and "+" buttons, 36px visible inside a 44px target, with the quantity between them (`aria-live="polite"`), and the line price. "−" at 1 becomes a remove (trash icon, `aria-label` "Remove Pav Bhaji").
- **Phone:** the 52px tray bar in the dock opens a bottom sheet (`dialog`, modal, `--surface-2`, radius 16 16 0 0, max-height 80dvh). Contents: "TRAY · Dragon Kitchen 69", the items with steppers, "₹228 + ₹11 GST + ₹30 delivery", the total 40px, a `primary md` "Get the bill" (sends "Show me the bill" as a user message) and Close. Esc and a tap on the backdrop (`rgba(0,0,0,.6)`) close it; focus returns to the tray bar. At 901–1240px the bar's "{restaurant} · n items" opens the same panel, at most 640px wide.
- Rules: one restaurant per cart (`CART_HAS_OTHER_RESTAURANT`); at most 20 of one dish (`QUANTITY_LIMIT`: "At most 20 of one dish per order."). A stepper change calls `/api/cart` with `mode: "set"` and the new quantity (0 removes).
- When a dish from another restaurant is added from a card, the card shows "Your tray has dishes from {restaurant}. One restaurant per order." and a `secondary sm` button "Empty tray and add" (`replace_cart: true`).
- A change while a bill is shown marks that bill out of date (4.2).
- States: hidden when empty; "Not ordered yet"; "Waiting for your yes" (lime blip); "Ordered" (check). While a change is saving, the stepper is disabled and the quantity shows "…".

### 4.4 Tracker

- Card, max-width 720 on the board. Eyebrow "ORDER ORD_7K2QX9M4TB · DRAGON KITCHEN 69"; the status word 80px display (56 on phones): "PLACED", "ACCEPTED", "PREPARING", "ON THE WAY", "DELIVERED".
- Five segments (10px bars, lime when done) with the label and time under each ("Placed 12:42", "Accepted 12:42", "Preparing ~12:43", "On the way ~12:44", "Delivered ~12:45"). Future times start with "~".
- "₹269 · cash on delivery. Pav Bhaji, Pani Puri (Special)."
- Cancel: while PLACED or ACCEPTED, a `danger` button "Cancel order · 75 s left" that counts down to PREPARING. It asks once in place ("Cancel this ₹269 order?" with "Yes, cancel" `danger` and "Keep it" `secondary`), then calls `POST /api/orders/{id}/cancel`. From PREPARING on, the button is replaced by "Cancel closed at 12:43 pm, when the kitchen started." with a clock icon. If the server refuses (`CANNOT_CANCEL`, the kitchen started in between), the same line appears. The demo skips the confirm step to keep the flow short. Saying or typing "cancel kar do" goes through Genie instead, as in F11.
- **Demo speed:** a fine-print line, always shown: "Demo speed: the simulator runs the whole journey in about 3 minutes." (as in the demo) The schedule is PLACED 0 s, ACCEPTED 20 s, PREPARING 75 s, ON THE WAY 130 s, DELIVERED 180 s (`lib/config.ts:77-83`).
- Live status comes from `GET /api/orders/{id}/events` (Server-Sent Events; it sends the current status at once and closes at DELIVERED or CANCELLED). If the stream fails, fall back to `GET /api/orders/{id}` every 5 s while the tab is visible. A status change is announced: "Order is now preparing."
- Cancelled: the word "CANCELLED" in `--danger`, segments greyed, "Cancelled at 12:42 pm. Nothing to pay."

## 5. States and copy

| Case | What shows |
|---|---|
| Empty (first visit) | Genie's greeting in the chat, in English: "Namaste {first name}. What would you like to eat?" On the board: eyebrow "THE BOARD", "PICKS AND BILLS LAND HERE" (72px, balanced over its lines), "Tap the lime mic and talk, or type. Genie's picks, your bill and your order show up on this side." |
| Genie working | The trace grows; no spinner. If nothing has arrived after 1.5 s, one row reads "Thinking…" with the `blip` dot |
| AI busy | The reply is the route's text in `--danger`: "Genie's AI service is busy or not responding right now. Please try again in a minute." with a `strong-outline` "Try again" (resends the same message, no second bubble). Try again is left out when the failed reply had already changed the tray or an order. In voice mode these words stay here and Genie adds only a short line and the button (`specs/genie-voice.md` 4) |
| Rate limited (429) | "Genie is getting too many requests right now (the AI service's rate limit). Please wait a minute and try again." + Try again |
| Offline | Inline notice under the composer: "You're offline. Your message will send when you're back." Send stays enabled; the message waits with "Waiting to send" under it |
| Session expired | `UNAUTHORIZED` → go to `/login?next=/chat` with the notice "You are not logged in. Log in and try again." |
| No match | Genie says so first, the trace shows the funnel, then up to 3 alternatives (F10) |
| Allergy block | Block row "Blocked: contains dairy (your allergy)"; Genie offers safe picks (F12) |
| Very long reply | No truncation; the trace folds when the next reply comes |
| Long restaurant or dish names | Wrap; never truncated, except the address in the header pill (ellipsis, full text in `title`) |

Buttons and labels are English. The greeting is English too. Genie's replies and the voice caption follow the user's language. Where there is no mic, no words mention talking.

## 6. Motion

Messages and rows enter with `up` (250ms, ease-out); the tray enters with `trayin` (320ms `--spring`); the out-of-date bill's contents fade to .6 (180ms). The bottom sheet slides up 280ms `--settle`, and down 200ms. Reduced motion: all appear and disappear at once.

## 7. Accessibility

- Landmarks: `header`, `main` (the chat), `section aria-label="Board"`, `aside aria-label="Tray"`. One `h1` (visually hidden: "Chat with Genie"); board headline `h2`; bill restaurant and dish names `h3`.
- New replies are not read automatically in full: the `role="status"` region announces "Genie replied." and the reply gets focus only when the user sent the message by voice.
- The trace `summary` is a real button with its step count. The bill's Yes is never focused automatically.
- Steppers: buttons with `aria-label` "Add one Pav Bhaji" / "Remove one Pav Bhaji"; the quantity is announced.
- Bottom sheet: `dialog` with `aria-labelledby` the tray title; focus is trapped inside while open.
- Keyboard: Enter sends; Shift+Enter makes a new line; Esc closes the sheet or leaves voice.

## 8. Intent

Must survive: the board as the place for results on a laptop and inline results on a phone; the open-newest, folded-older trace; the bill's huge total with the checks beside it; a cart change always cancelling the shown bill; "Demo speed" on the tracker. Flexible: the fallback polling interval (3–10 s), the bottom sheet versus a full-screen panel on phones, the trace timings.
