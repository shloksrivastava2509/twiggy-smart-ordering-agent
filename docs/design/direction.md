# Twiggy visual direction: three proposals (T4)

**Status:** proposal for discussion with the owner. Nothing here is approved yet.
Once a direction is chosen, the designer writes `system.md` (tokens) and the screen
specs (T11). Until then, no token in this file is final.

**Previews** (static HTML, open in a browser, no build step):

| File | What it is |
|---|---|
| `docs/design/previews/index.html` | Links to the three, plus a one-table comparison |
| `docs/design/previews/direction-a.html` | A · Counter |
| `docs/design/previews/direction-b.html` | B · Menu Card |
| `docs/design/previews/direction-c.html` | C · Night Board |

Each preview shows the same main chat screen (works from 320px to 1440px and beyond),
then, below it, three secondary states: tracking after "haan", voice input in Hindi
and the signup diet question. Fonts load from Google Fonts, so the previews need an
internet connection to show the intended type.

---

## 1. Who this is for, and what the screen has to do

**Primary users.** People ordering lunch or dinner in Bengaluru, Mumbai, Delhi,
Hyderabad, Chennai and Pune. Most are on mid-range Android phones (360 to 412px
wide), some on laptops. They write in Roman Hinglish ("300 ke andar"), sometimes
speak Hindi, and think in all-in rupees. For many, veg or non-veg is the first filter,
and some carry allergies that matter more than taste.

**Second audience.** A competition judge, probably on a laptop, looking for three
things in a few seconds: visible tool calls, guardrails that work, and voice.

**The job of the main screen, in order:**
1. Say what you want, by typing or speaking.
2. See what Genie did and why the choices are safe for you.
3. Pick a dish.
4. Read the bill and say yes (or no).
5. Watch the order arrive, and cancel while you still can.

The one thing every direction makes the user notice first: **the bill with its Yes
button.** It is the only irreversible step, so it is the boldest element on screen.

---

## 2. What all three directions share

These are not options. They hold whichever direction is chosen.

### 2.1 Safety marks and colour
1. **Brand green is a surface, never a stroke. The veg-mark green is a stroke, never a
   surface.** Brand green appears only as filled areas (the Yes button, progress fills,
   the logo tile). The veg mark (`#0B7A35`) appears only as its own outlined square
   with a dot. Neither is ever used in the other's form.
2. **Diet marks follow the FSSAI style and always carry the word.** Veg: green square
   outline with a filled circle, plus "Veg". Non-veg: brown (`#8B3A1A`) square with a
   filled triangle, plus "Non-veg". Egg has no official mark: amber (`#8A5A00`) square
   with an egg-shaped oval, plus "Egg". The mark has a white backing square, so it
   reads the same on light, mint, lime and black backgrounds. The mark is never shown
   alone, never as a colour dot, never as a tinted row.
3. **Allergens are words.** "Contains gluten, dairy." The allergen the user asked to
   avoid is confirmed separately with a check icon and words ("No peanut"), and the
   bill carries "Allergens as listed by the restaurant." Colour is never the only
   signal; the dataset's tags stay the source of truth.
4. **Food colours avoid red, brown and green**, because Indian users read those as diet
   marks. This matters most in Direction C, which colour-codes cuisines.

### 2.2 Money, constraints and the bill
5. **Choices show all-in prices**: "₹150 all-in", with the split "₹114 + ₹6 GST + ₹30
   delivery" next to it. GST is 5% of the food, rounded to whole rupees.
6. **The constraints Genie applied are always shown**: "Keeping to: Veg · Spice 3+ · No
   peanut · Under ₹300 all-in · Within 30 min." This is where the judge sees the
   guardrails, and where the user sees Genie understood "300 ke andar".
7. **The preview is a bill**: dishes, subtotal, GST 5%, ₹30 delivery, total, cash on
   delivery, address, four plain-language checks, the expiry time, a Yes button, a No
   button and the line "You can also type or say 'haan'". The cart states that
   changing it cancels the preview.

### 2.3 Trace, language and type
8. **The tool trace reads as plain words first** ("Searched restaurants in Delhi · 21
   dishes at 6 restaurants fit"), with the tool name and time second and raw JSON on
   demand. The trace is never read aloud by text-to-speech.
9. **Interface chrome is plain English; Genie mirrors the user's language.** Roman
   Hinglish is marked `lang="hi-Latn"`, Devanagari `lang="hi"`.
10. **Every font has the rupee sign and Devanagari** (checked, see section 9). Numbers
    use tabular figures. Ticks, arrows and "≤" are drawn as SVG icons, not typed
    characters, because none of the chosen fonts has them.

### 2.4 Accessibility and build
11. **Accessibility baseline.**
    - Touch targets are at least 44px.
    - Focus rings are 3px and visible on every surface.
    - The message list is a polite `role="log"`; cart and tracking changes are announced with `role="status"`.
    - All motion respects `prefers-reduced-motion`.
12. **Motion animates transform and opacity only.** Nothing animates layout.
13. **Build.**
    - CSS Modules with custom properties, and no UI library.
    - Fonts are self-hosted at build time with `next/font/google`, which ships with Next, so no new dependency. Include the `latin-ext` subset, because that is where the rupee sign lives. Devanagari loads only when Devanagari text appears.
    - Dish rows use container queries, so the same component works in a chat column, a board or a sheet.

### 2.5 What to avoid (all directions)
- Uber or Uber Eats names, logos, the Uber Move font, photos or the exact layout.
  None of the previews uses them.
- Stock gradients, purple "AI" palettes, sparkle icons, robot avatars, glowing orbs.
- Fake food photos, stock images, hotlinked pictures.
- Decoration that means nothing. Each decorative element in the previews carries
  meaning: the bill's torn edge means "bill", and the cuisine colour means cuisine.

### 2.6 Awkward cases (styled per direction, specified after the choice)
- **Streaming.** Trace rows appear as each tool runs, with a "Working" row. Text
  streams under them.
- **A blocked dish.** A trace row in the error style with words: "Blocked: contains
  peanut (your allergy)".
- **Nothing matches.** For example, no soy-free veg Chinese. Genie says so first; the
  trace shows the funnel ("12 Chinese veg dishes, 0 without soy"); up to three
  alternatives follow.
- **Long names.** Dish names wrap and are never truncated. Restaurant names may
  truncate only inside small chips.
- **Over budget, flexible.** The bill shows the overage in words ("₹18 over your ₹300;
  say yes only if that is fine").

---

## 3. Sample content used in all three previews

Real dataset rows, chosen to obey the request "Kuch spicy veg khana, 300 ke andar, no
peanuts". The profile is veg with a peanut allergy, the city is Delhi, and the
delivery-time cap is 30 min.

**Why Delhi.** The same request in Bengaluru has only one match within 30 minutes. In
Delhi, 21 dishes at 6 open restaurants pass every filter. The search funnel is: 450 dishes at
open restaurants, 319 veg, 254 without peanut, 103 with spice 3 or more, 51 within
₹300 all-in, and 21 within 30 minutes.

| Dish (id) | Restaurant | Price | GST | All-in | ETA | Spice | Allergens |
|---|---|---|---|---|---|---|---|
| Pav Bhaji (D1702) | Dragon Kitchen 69 (R069), Street Food, 4.0 | ₹114 | ₹6 | ₹150 | 19 min | 3 | gluten, dairy |
| Chole Bhature (Regular) (D0811) | Tadka Express 33 (R033), North Indian, 4.3 | ₹184 | ₹9 | ₹223 | 25 min | 3 | gluten |
| Schezwan Fried Rice (D0653) | Sweet House 27 (R027), Chinese, 3.6 | ₹231 | ₹12 | ₹273 | 26 min | 5 | soy |
| Pani Puri (Special) (D1709), added in turn 2 | Dragon Kitchen 69 (R069) | ₹114 | ₹6 | ₹150 | 24 min | 4 | gluten |

- **Cart.** Pav Bhaji + Pani Puri (Special): subtotal ₹228, GST round(11.4) = ₹11,
  delivery ₹30, **total ₹269**. That is ₹31 under ₹300.
- **Cart ETA.** Slowest prep (15 min) plus travel from R069 (1.36 km, 9 min) = 24 min.
- **Menu check.** `get_menu R069` returns 25 dishes, and 8 fit the profile; 4 are
  non-veg and 13 contain peanut. Street food is full of peanut, which makes this a
  good demonstration of the guard.
- **ETA formula.** The plan's ETA formula and Delhi city centre are used throughout.
- **Tracking.** Times follow amendment L7 (accepted at 20 s, so 55 s of the 75 s
  cancel window remain).

---

## 4. Direction A · Counter

> White counter, black type, one fresh green for the moment you commit. Everything
> about the order is on the counter: the chat on the left, the cart always in view on
> the right.

**Concept, and why it fits.** It is the closest reading of the owner's brief: clean,
black and white, a green "go". A takeaway counter is where you say what you want,
watch it being put together and see the bill before you pay. People ordering on a
₹300 budget want to see the running total at all times, and the always-visible cart
gives the judge the live cart panel and the tool trace side by side.

**First thing noticed.** The bill card, with its 2px black border and full-width
green "Yes, place order · ₹269".

### Palette
| Token (proposal) | Hex | Role | Contrast |
|---|---|---|---|
| `--ink` | `#101010` | Text, user bubbles, primary outlines | 19.03:1 on white |
| `--paper` | `#FFFFFF` | Main background | — |
| `--surface` | `#F3F3F0` | Cart rail, chips, plate tiles | ink 17.12:1 |
| `--muted` | `#5A5A55` | Secondary text | 6.93:1 on white, 6.24:1 on surface |
| `--line` | `#E2E2DD` | Dividers (decorative only) | — |
| `--line-strong` | `#8C8C86` | Input and control borders | 3.38:1 on white |
| `--go` | `#3CCF6E` | Yes button, progress fill, logo leaf | ink on it 9.37:1 |
| `--go-press` | `#33B95F` | Pressed or hover Yes | ink on it 7.47:1 |
| `--danger` | `#B42318` | Cancel, errors | 6.57:1 on white |

- **Hue clash.** `--go` has almost the same hue as the veg mark (140° against 143°).
  They are kept apart by lightness (2.69:1 between them) and by the surface-versus-stroke
  rule. This is the direction where that rule matters most.
- **Button boundary.** `--go` against white is only 2.03:1. This is acceptable because
  the button is identified by its black text, but it means green must never be used
  for thin lines or small icons.
- **Uber's green.** For reference, Uber's green is about `#06C167` (hue 151°). Ours is
  deliberately different.

### Type
- **Typeface.** Mukta (Ek Type, OFL) for everything, in weights 400, 600 and 800. It is
  an Indian humanist sans with native Devanagari, compact and friendly, and nothing
  like Uber Move.
- **Mono.** IBM Plex Mono 400, only for tool names and raw JSON.
- **Scale.** 13, 14, 16, 18, 22 and 28px, with line height 1.45. Dish names are 22px
  at weight 800, and the bill total is 28px at weight 800.

### Layout
- **Wide (≥1181px).**
  - Sticky 64px top bar: wordmark, delivery address pill, profile chips, account.
  - Grid `minmax(0,1fr) 400px`. The chat column centres a 780px reading column.
  - The cart rail is sticky, as tall as the viewport, on `--surface`.
  - The composer is sticky at the bottom of the chat column.
- **Medium (861 to 1180px).** The rail narrows to 340px. Profile chips and cart
  thumbnails drop.
- **Narrow (≤860px).**
  - One column. The cart becomes a black bar above the composer ("2 · View cart ·
    ₹269"), which opens a bottom sheet (`<dialog>`).
  - Dish rows reflow through a container query: the price and button move under the
    text.
  - The send button appears only when there is text; otherwise the mic takes its place.

### Component character
- **Shape.** 8px radius on controls and 12px on containers. Chips are 6px squares,
  not pills. The bill card has a 16px radius and a 2px ink border. Hairline dividers.
- **Messages.** User messages are black bubbles. Genie has no bubble: its name sits on
  a small black tile with the leaf.
- **Trace.** A bordered step list above Genie's text, each row with a check-in-circle
  icon.
- **Dish rows.** One bordered group with dividers, not a stack of cards.

### Food without photographs
- **The drawings.** Small top-down plate drawings: flat shapes on a white plate, on a
  grey tile, 76px in lists and 44px in the cart. The 46 dish families group into about
  16 drawings, several sharing a shape with a colour parameter:
  - curry bowl
  - rice bowl
  - biryani handi
  - dosa
  - idli and vada
  - upma or khichdi mound
  - thali
  - pav (bhaji, vada pav, dabeli)
  - puri chaat
  - fried bread with bowl (bhature, paratha)
  - noodles
  - Manchurian or chilli
  - salad bowl
  - roll
  - fish fry
  - sweets
- **Size and cost.** Each drawing is an inline SVG of about 1 to 2 KB. The designer
  supplies them as an SVG sprite, so they cost the coder almost nothing.
- **Rule.** A drawing never signals diet. A paneer curry and a chicken curry share the
  same bowl; only the mark and the word say which is which. Drawings use no green.

### Motion
| Trigger | What moves | Duration and easing | Reduced motion |
|---|---|---|---|
| Trace row arrives | opacity 0→1, translateY 4px→0 | 220ms `cubic-bezier(.2,.7,.2,1)`, 60ms stagger | Appears at once |
| Cart line added | Highlight overlay fades out | 600ms ease-out | No highlight |
| Yes pressed | scale .98 | 100ms | None |
| Listening | Two rings: scale 1→1.7, fade | 1.6s loop | Static green mic plus the "Listening" label |
| Tracking bar | scaleX to the current step | 600ms | Set directly |

### Logo idea
A lowercase "twiggy" wordmark in Mukta 800, whose "i" has a small green leaf as its
dot. The app icon is that leafed "ı" on a black tile.
- **For:** simple, legible at 16px, and it ties "twig" to the name.
- **Against:** a leaf on an "i" is a familiar idea in eco branding, so it needs a
  distinctive leaf shape to be ownable.

### Strengths
- Most faithful to the owner's Uber-inspired brief, and the most familiar to users.
- The cart total is always visible on a laptop, and the trace, cart and bill are on
  screen together for the judge.
- Cheapest to build: a standard grid, light theme only, one font family.
- The plate drawings give the dishes warmth without pretending to be photos.

### Weaknesses
- The layout itself (chat plus right rail) is the least distinctive. Its character
  rests on the drawings, the "Keeping to" row and the bill, and with a weak logo it
  could pass for any commerce chat.
- The plate set is about 16 drawings that must be drawn well. A clumsy plate looks
  cheaper than no plate.
- The green is close in hue to the veg mark, so it relies on discipline.

**Build cost: low.** One page grid, one sticky rail, one sheet on phones, a `Plate`
component reading from an SVG sprite, and one font family.

---

## 5. Direction B · Menu Card

> Twiggy as a well-set menu and an honest bill. Dishes are described in words, Genie's
> working sits in the margin as notes, and the cart is an order pad.

**Concept, and why it fits.** With no photographs, let language carry the appetite,
the way good Indian restaurant menus do. Each dish gets one line Twiggy writes ("Buttery bhaji mashed on the tawa, with two soft pav for
mopping up"). The tool trace becomes numbered margin notes beside each reply, like a
waiter's pencil notes, so the conversation reads cleanly while the judge can still
see every tool call. The preview is literally a bill, with dot leaders and a torn top
edge. Black, white and a deep bottle green keep it in the brief's palette while
giving it a calmer, more grown-up voice.

**First thing noticed.** The dish names, set large in a serif, and then the bill on
pale mint with its large total.

### Palette
| Token (proposal) | Hex | Role | Contrast |
|---|---|---|---|
| `--ink` | `#1A1712` | Text, rules | 17.71:1 on paper |
| `--paper` | `#FFFEFA` | Background (a warm white) | — |
| `--muted` | `#645D52` | Secondary text | 6.44:1 on paper, 5.56:1 on mint |
| `--pencil` | `#4F5A63` | Margin notes | 6.99:1 on paper |
| `--rule` | `#E6E0D4` | Hairlines (decorative) | — |
| `--rule-strong` | `#8F877A` | Input borders, dot leaders | 3.52:1 on paper |
| `--bottle` | `#0E4A33` | Yes button, order-pad header, phone order strip | white on it 10.26:1 |
| `--bottle-press` | `#0A3A28` | Pressed Yes | white on it 12.74:1 |
| `--mint` | `#E5F0E8` | The bill | ink 15.28:1; veg mark 4.67:1 |
| `--danger` | `#A3221B` | Cancel, errors | 7.43:1 on paper |

Bottle green is darker and bluer than the veg mark (157° against 143°, 1.88:1 between
them). It appears only as large filled areas.

### Type
- **Typefaces.**
  - Eczar (Rosetta, OFL) for dish names, Genie's words, the bill and headings. It is a
    display serif designed for Devanagari and Latin together, so Hindi interim text
    looks as good as English.
  - Martel Sans (OFL) for the interface and the user's own words. Small caps with
    0.12em tracking for labels.
  - IBM Plex Mono for raw JSON only.
- **Scale.** Dish names are Eczar 600 at 28px (23px on phones). Genie's text is Eczar
  400 at 19px with line height 1.6. User text is Martel Sans 600 at 21px. The bill
  total is Eczar 700 at 40px.
- **Speakers.** Speakers are told apart by typeface and a small-caps label ("YOU ·
  12:40 PM", "GENIE · 12:40 PM"), not by bubbles.

### Layout
- **Wide (≥1241px).** Three zones on a centred 1360px grid:
  - the order pad (300px, sticky);
  - the conversation (up to 640px);
  - the margin notes (250px), aligned with the turn they belong to and sticky within it.
- **Medium (901 to 1240px).** Order pad plus conversation. The notes move under each
  reply as footnotes, in a `<details>` element.
- **Narrow (≤900px).**
  - The order pad becomes a bottle-green strip under the header ("YOUR ORDER · 2 ITEMS
    · ₹269"), which expands.
  - The notes stay as footnotes, collapsed to one line by default.
  - The composer is sticky at the bottom.
- **Why the cart is on the left.** It turns the page into pad, conversation and notes,
  which is the main structural difference from A. It is unusual, and that is a fair
  thing to discuss (see question 2).

### Component character
- Square-cornered: a 2px radius everywhere.
- Rules instead of boxes. A 2px ink rule opens the menu and the masthead.
- Dot leaders join dish names to prices and bill lines to amounts.
- Buttons are outlined rectangles; only Yes is filled.
- The bill's torn edge is a CSS gradient. It is cheap and can be dropped.

### Food without photographs
- **The words.** Words do the work: one sensory line per dish family (46 lines), written
  by Twiggy, shown under the dish name.
- **Rules for the copy.**
  - It never names an ingredient that is an allergen, and never claims an absence
    ("nut-free").
  - It never contradicts the dataset's tags. Every family in the dataset has one
    consistent allergen set (checked: 0 of 46 vary), so one line per family is safe.
  - The allergen line underneath stays the source of truth.

### Motion
| Trigger | What moves | Duration and easing | Reduced motion |
|---|---|---|---|
| Note added | opacity plus translateY 6px | 280ms ease-out, 80ms stagger | Appears at once |
| Bill arrives | opacity plus translateY 8px | 280ms ease-out | Appears at once |
| Listening | Red dot blinks (opacity) | 1.6s loop | Steady dot |

Motion is deliberately slow and sparse, like ink settling, with no loops except
listening.

### Logo idea
A "Twiggy" wordmark in Eczar 700, with a thin twig and two bottle-green leaves growing
from the tail of the "y". The app icon is a serif "T" with the same sprig on paper.
- **For:** warm, ownable, and it belongs with a menu.
- **Against:** the sprig is fine detail and needs a simplified version below 24px.

### Strengths
- The most distinctive and the most "made for this product". The swap-the-logo test
  fails clearly: only a food menu looks like this.
- The margin-notes trace is the most readable way to show tool calls without
  cluttering the chat, which is a strong story for the judge.
- The bill feels trustworthy. Dot leaders make the GST arithmetic easy to follow.
- Devanagari in Eczar is beautiful, so voice in Hindi looks intentional.

### Weaknesses
- Furthest from the Uber brief. A serif, warm white and editorial rules read "premium
  magazine" more than "fast delivery".
- 46 lines of copy to write and check. If a line is wrong, users may trust it.
- Three zones need a wide screen. On a 1366px laptop the notes are already footnotes.
- The cart on the left is unusual and may surprise people.

**Build cost: medium.**
- Per-turn subgrid for the notes.
- A `<details>` element that is forced open on wide screens. This needs a small
  `matchMedia` hook or the `::details-content` pseudo-element.
- A dish-copy data file.
- Two font families.

---

## 6. Direction C · Night Board

**Decision, Dec 2026: chosen, with two changes from the owner.** The cuisine colour blocks and their tokens are removed (decision D4): a dish is shown by its name set large, or by a licensed photo, never on a tinted block. The mic turns into Genie. The tokens and components to build from are in `system.md`; the dish card is in `specs/dish-tile.md`. The rest of this section is the original proposal, kept for the record.


> The board behind a late-night stall. Black, huge condensed lettering, cuisine colours
> and a lime "go". Genie pins dishes and the bill on a board you can read from across
> the room.

**Concept, and why it fits.** Indian street-food counters sell with big painted
boards, bright colours and bold lettering, not photos. C turns that into the
interface:
- On a laptop, the conversation is a narrow column on the left and Genie's results go
  on a wide board on the right. The judge sees picks, bill and tray at a glance.
- The cart is a tray docked to the bottom of the board.
- Voice is treated as a headline feature: the mic is a 60px lime button. The voice
  bonus is worth up to 30 points.

Black and lime honour the black, white and green brief in a night-time key.

**First thing noticed.** The board headline "3 SPICY VEG PICKS UNDER ₹300", then the
coloured dish blocks, then the 96px total next to the lime Yes.

### Palette
| Token (proposal) | Hex | Role | Contrast |
|---|---|---|---|
| `--bg` | `#0B0B0A` | Board background | text 17.72:1 |
| `--surface` | `#151513` | Chat column, cards | text 16.46:1 |
| `--surface-2` | `#20201D` | Tray, bill side, inputs | text 14.70:1 |
| `--text` | `#F4F3EE` | Text; user bubble background (ink on it 17.72:1) | — |
| `--muted` | `#A6A59C` | Secondary text | 7.95:1 on bg, 7.39:1 on surface, 6.60:1 on surface-2 |
| `--line-strong` | `#7A7970` | Borders of controls | 4.18:1 on surface, 4.50:1 on bg |
| `--lime` | `#C8F03C` | Yes, Add to tray, mic, selected options, focus ring | ink on it 14.99:1; against bg 14.99:1 |
| `--lime-press` | `#B4DC2A` | Pressed | ink on it 12.39:1 |
| `--danger` | `#FF8A7A` | Cancel, errors | 7.98:1 on surface |

**Cuisine fields** (all with ink text, and deliberately no reds, browns or greens):

| Cuisine | Hex | Ink on it |
|---|---|---|
| Street Food | `#F28A30` | 7.93:1 |
| North Indian | `#F5C142` | 11.80:1 |
| South Indian | `#EFE4CC` | 15.60:1 |
| Biryani | `#D9A066` | 8.60:1 |
| Chinese | `#E4508A` | 5.45:1 |
| Desserts | `#F4B6C8` | 11.60:1 |
| Seafood | `#6FA3E0` | 7.49:1 |
| Healthy | `#9A80D6` | 6.03:1 |

- **Lime versus the veg mark.** Lime is yellow-green (73°) against the veg mark's 143°,
  4.15:1 between them, and the mark always sits on its own white square.
- **Dark only.** This direction is dark-only. A light version would be a second theme
  to design and test.

### Type
- **Typeface.** Anek Devanagari (Ek Type, OFL), one variable font with width and
  weight axes:
  - Condensed (width 75%, weight 800, uppercase) for dish names, headlines, totals and
    big buttons.
  - Normal width (weights 400 and 600) for text.
- **Mono.** IBM Plex Mono for the console trace and small eyebrow labels.
- **Measured with the real fonts.**
  - "SCHEZWAN" at 50px is 173px wide, inside a 269px tile.
  - The headline at 56px is 551px, inside 936px.
  - The ₹269 total at 96px is 149px.
- **Fix needed.** Anek's middle dot sits tight, so separators should be spaced
  elements, not typed " · ".

### Layout
- **Wide (≥1241px).**
  - Grid `440px minmax(0,1fr)`, each column scrolling on its own, the whole thing
    filling the viewport.
  - Chat on `--surface` with its composer at the bottom.
  - The board shows the latest picks as three tiles, then the bill. The tray is sticky
    at the board's bottom with steppers.
  - The chat links to them ("3 picks on the board →").
- **Medium (901 to 1240px).** The chat column is 380px. The tray collapses to a summary
  line. The bill stacks into one column.
- **Narrow (≤900px).**
  - The board disappears and the same picks and bill render inline in the chat.
  - The tray becomes a bar above the composer, with the 56px lime mic.

### Component character
- **Tiles.** A colour field about 190px tall carries the cuisine label, a black price
  chip ("₹150 ALL-IN") and the dish name in 50px condensed capitals. Below it, on dark:
  restaurant, veg mark, a five-segment spice bar with "Spice 3/5", time, allergens, and
  a full-width lime "ADD TO TRAY". Added dishes switch to an outlined "IN TRAY".
- **Trace.** A console block under Genie's name: a plain label, the result, and a mono
  line with the tool call.
- **Shape.** 10px radius on controls, 16px on cards.

### Food without photographs
Colour and lettering, the way street boards do it. The cuisine colour gives warmth and
a quick sense of what kind of food it is. The dish name, huge and condensed, does
what a photo would: it fills the tile and makes you read it.
- **Cost.** Eight colour tokens, no drawings and no copy.
- **Rule.** The cuisine label is always written, so colour is never the only signal.

### Motion
| Trigger | What moves | Duration and easing | Reduced motion |
|---|---|---|---|
| Picks pinned | Tiles rise: translateY 16px plus opacity | 300ms ease-out, 50ms stagger | Appear at once |
| First item added | Tray springs up: translateY 100%→0 | 320ms `cubic-bezier(.2,.9,.25,1.15)` | Appears at once |
| Tracking | Segments fill with scaleX | 400ms ease-out | Set directly |
| Listening | Five lime bars pulse with scaleY | 1s loop (a timed pulse, not real audio levels) | Static bars |
| Yes pressed | scale .98 | 100ms | None |

### Logo idea
A forked twig, drawn so it also reads as a "Y" and carries one leaf, in ink on a lime
rounded-square tile. The wordmark is "TWIGGY" in Anek condensed 800.
- **For:** the mark is simple, works at 16px and is the most ownable of the three
  ideas.
- **Against:** the Y-twig needs care so it does not read as a generic "Y" logo.

### Strengths
- The most striking on a laptop. It will stand out to a judge, and the board shows
  more information at once.
- Voice-first presentation supports the bonus.
- The colour-and-lettering answer to "no photos" is bold, cheap and very Indian.
- The forked-twig mark is the strongest logo idea.

### Weaknesses
- Furthest from Uber's light look, and dark-only.
- Food on black at lunchtime feels like evening.
- The most to build:
  - two scroll containers;
  - results that render on the board on wide screens and inline on phones;
  - a dark theme to test for contrast in every state.
- On phones, each tile is tall (about 400px), so three picks take a lot of scrolling.
- At 1366 × 768 the tray and the header leave a short board.
- Colour fields need constant discipline to avoid reds and greens, even though "chilli"
  red is the natural colour for Chinese food.

**Build cost: high.**
- Render each tool output once and decide its placement with a `matchMedia` hook. Do
  not duplicate the DOM, which the preview does only for convenience.
- Spring motion.
- Eight cuisine tokens.
- A dark-only theme.

---

## 7. Side by side

| | A · Counter | B · Menu Card | C · Night Board |
|---|---|---|---|
| Faithful to the Uber-like brief | High | Low to medium | Medium (dark) |
| Distinctive (swap-the-logo test) | Medium | High | High |
| Food without photos | Plate drawings | Written descriptions | Colour fields + giant type |
| Where the cart lives | Right rail; bar and sheet on phones | Left order pad; strip on phones | Tray under the board; bar on phones |
| Tool trace | Step list above the reply | Margin notes / footnotes | Console under Genie's name |
| Density | Medium | Airy | Bold, few large items |
| Phone experience | Strong | Good | Heavy scrolling |
| Judge on a laptop | Clear | Elegant | Most striking |
| Build cost (2 days of UI time) | Low | Medium | High |
| Biggest risk | Looking generic | Reading as "slow, premium" | Scope and dark-theme polish |

---

## 8. Recommendation

**Build Direction A (Counter), and consider two borrowings that cost little.**

**Why A.**
- It is what the owner asked for, and users already understand it.
- It shows the judge the cart, the trace and the bill at once.
- It is the cheapest to build in the two days of UI time left before the freeze on
  26 December. That matters more than novelty, because the owner must also explain
  every line.
- Its weakness (looking generic) is fixed by the details, not the layout: the plate
  drawings, the "Keeping to" constraints row, the all-in prices, the bill card and a
  better logo.

**The two borrowings** (each is optional, and each is an owner decision):
1. **From C, the forked-twig mark** as Twiggy's logo, recoloured to A's green tile. It
   is the strongest mark of the three and costs nothing to build.
2. **From C, a larger mic** (56 to 60px) in the composer, so voice reads as a feature.
   It costs one size token.

**What I would not borrow.** B's margin notes and C's board. Each is a layout idea that
only works inside its own direction.

**If the owner wants a bolder identity and accepts more build risk,** B is the better
second choice than C: it costs less, stays light, and works on phones.

---

## 9. Verification notes

- **Glyph coverage.** Checked by rendering in Chrome with the real Google Fonts files.
  - The rupee sign and Devanagari are present in Mukta, Eczar, Martel Sans and Anek
    Devanagari (and Hind and Tiro Devanagari Hindi, which were considered).
  - IBM Plex Mono has the rupee sign but no Devanagari. That is fine, because it is
    only used for JSON and tool names.
  - JetBrains Mono, Roboto Mono and Palanquin Dark lack the rupee sign, so they were
    rejected.
  - None of the chosen fonts was relied on for ✓, → or ≤; those are SVG icons.
- **Layouts were rendered in the browser** at 1440 × 900, 1024 × 768 and 375 × 812:
  - no horizontal overflow at any of these sizes;
  - sticky headers, rails, docks and trays behave;
  - fixed: dish-row wrapping on phones, the B order strip, the C tray height at
    medium widths, and a class collision in C.
- **Font limitation in the pane.** The pane opens local files without network access,
  so those renders used local fallback fonts (Mukta Mahee, which shares Mukta's Latin
  design; Georgia; Avenir Next Condensed).
  - The real Anek, Eczar and Mukta were rendered separately in a networked tab, and the
    tightest text was measured against its boxes. Everything fits, and the real fonts
    are narrower than the fallbacks.
  - The three full pages have **not** been seen end to end with the real fonts.
- **Contrast.** All ratios above are WCAG 2.x relative-luminance ratios, computed from
  the hex values.
- **Sample data.** Every dish, price, ETA, allergen and count in the previews was
  computed from `1797832421911-twiggy_genie_v1/` with the plan's formulas (section 3).

---

## 10. Questions for the owner

1. **Which direction?** A, B or C, or A with one or both of the borrowings in section 8.
2. **Where should the cart sit on a laptop?** Right (A), left as an order pad (B) or
   docked under the results (C)? On phones all three use a bar or strip. Is a bottom
   bar (A, C) or a top strip (B) better for you?
3. **Logo.** Which idea: leaf on the "i" (A), the sprig on the "y" (B) or the forked-twig
   Y (C)? Is there any existing Twiggy mark, colour or name rule to respect?
4. **Light, dark or both?** A and B are light-only and C is dark-only. Supporting both
   doubles the contrast and QA work, so I suggest one theme for the deadline.
5. **Food imagery.** For A, is it fine that a veg and a non-veg version of a dish share
   the same drawing (the mark and the word carry the diet)? For B, are you comfortable
   with Twiggy writing one line per dish family, which you would need to read and
   approve?
6. **Can people edit the cart directly?** The previews have − and + steppers in the
   cart. Editing cancels the current preview, and Genie must make a new one. The other
   option is a read-only cart, changed only through chat. That is simpler and safer
   for the confirmation rule, but less convenient.
7. **Tracking times.** The simulator delivers in about 3 minutes, while the bill says
   "about 24 min". Show the simulator's clock with a "Demo speed" label (as in the
   previews), or the computed ETA?
8. **Button language.** Keep the interface in English ("Yes, place order") with Genie
   speaking Hinglish, or use Hinglish labels ("Haan, order karo")?
9. **Trace after a reply finishes.** Should the tool steps stay expanded (best for the
   judge) or collapse to one line such as "4 steps · 1.1 s" (calmer for users)? My
   suggestion: expanded for the latest turn, collapsed for older turns.
10. **How prominent is voice?** Is voice a headline feature (big mic, as in C) or a
    secondary input next to typing (A, B)?
