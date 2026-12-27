# Twiggy design system: Night Board

Status: approved direction (C, Night Board), final for build, 23 Dec 2026. Updated 24 Dec 2026 after design QA of the build.
Source of truth for values: this file. `docs/design/previews/genie-demo.html` uses the same values; if they ever disagree, this file wins and the demo is the bug.
Screen specs: `specs/chat.md`, `specs/dish-tile.md`, `specs/genie-voice.md`, `specs/auth.md`, `specs/profile.md`.

## 0. Rules that carry the design

1. **Dark theme only.** No light mode, no `prefers-color-scheme` switch. Set `<meta name="color-scheme" content="dark">`.
2. **Lime is a surface, never a thin line.** It fills the go buttons, the mic, progress fills, the logo tile and the genie. The one exception is the 3px focus ring.
3. **The veg green is a stroke, never a surface.** It appears only inside the diet mark. Diet marks always carry their word ("Veg"). Allergens are words.
4. **No cuisine colours.** Decision D4 (owner, Dec 2026): dishes are shown by name, set large, with nothing behind them. No tinted blocks, no drawn food.
5. **English for buttons, labels and system text. Genie's replies follow the user's language** (English, Hindi or Hinglish).
6. **One go per screen.** At most one lime primary button is in view at a time, apart from Add to tray on dish cards.
7. **Every state has words.** Colour, motion and icons repeat what the words say.

## 1. Tokens

Write these as CSS custom properties on `:root`. Components use tokens only; no one-off values except where a spec gives a component size.

### 1.1 Colour

| Token | Value | Role | Contrast |
|---|---|---|---|
| `--bg` | `#0B0B0A` | Page and board background; input fill | text 17.7:1 |
| `--surface` | `#151513` | Chat column, cards, dock | text 16.5:1 |
| `--surface-2` | `#20201D` | Bill total side, tray bar, pills, raised parts | text 14.7:1 |
| `--line` | `#34342F` | Dividers and card borders (decorative only) | — |
| `--line-strong` | `#7A7970` | Borders of controls (inputs, outline buttons, chips) | 4.2:1 on surface, 4.5:1 on bg |
| `--text` | `#F4F3EE` | Text; the user's chat bubble; the handi | — |
| `--muted` | `#A6A59C` | Secondary text | 7.9:1 on bg, 7.4:1 on surface, 6.6:1 on surface-2 |
| `--ink` | `#0B0B0A` | Text on lime and on the user bubble | 15.0:1 on lime, 17.7:1 on text |
| `--lime` | `#C8F03C` | Primary buttons, mic, fills, focus ring, genie | 15.0:1 on bg |
| `--lime-press` | `#B4DC2A` | Hover and pressed primary | ink 12.4:1 |
| `--danger` | `#FF8A7A` | Errors, blocks, cancel, over-limit | 8.0:1 on surface |
| `--veg` | `#0B7A35` | Veg mark stroke and dot only | on its white backing |
| `--nonveg` | `#8B3A1A` | Non-veg mark only | on its white backing |
| `--egg` | `#8A5A00` | Egg mark only | on its white backing |

There is no success green and no warning yellow. Success is said in words with a check icon in `--text`. Warnings use `--danger` only when something was refused or blocked; otherwise a notice is plain `--text` with an icon.

### 1.2 Type

| Token | Value |
|---|---|
| `--font` | `"Anek Devanagari", "Avenir Next", "Mukta Mahee", system-ui, sans-serif` (body, Devanagari included) |
| `--display` | `"Anek Devanagari", "Avenir Next Condensed", "Arial Narrow", system-ui, sans-serif`, used with `font-stretch: 75%; font-weight: 800; text-transform: uppercase; letter-spacing: .005em` (class `.cond`) |
| `--mono` | `"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace` |

Load Anek Devanagari as a variable font with `wdth 75..100` and `wght 400..800`, and IBM Plex Mono 400 and 500, with `font-display: swap`. Body: `400 16px/1.45 var(--font)`, `font-variant-numeric: tabular-nums`.

The step names below are labels for this table. The build writes the sizes in each component; only the families are custom properties.

| Step | Size / line-height | Family, weight | Used for |
|---|---|---|---|
| `--t-hero` | 96 / .85 | display | Bill total when the board is 700px or wider (72 when it is 540–699px, 80 when the bill is one column on a laptop, 72 on phones) |
| `--t-d1` | 80 / .86 | display | Tracker status word (56 on phones) |
| `--t-d2` | 64–72 / .9 | display | Board empty state, a question on the board |
| `--t-d3` | 56 / .92 | display | Board headline |
| `--t-d4` | 40–44 / .9 | display | Dish name (40 on the board, 36 inline on phones), bill restaurant (30 on phones), tray total |
| `--t-d5` | 28–30 / 1 | display | Card price, brand word, tray title |
| `--t-caption` | 24 / 1.3 (22 on phones) | body 600 | Live voice caption |
| `--t-chat` | 17 / 1.5 | body 400 | Genie's reply, the user's bubble (500), inputs |
| `--t-body` | 16 / 1.45 | body 400 | Default |
| `--t-small` | 14–15 / 1.4 | body 400–600 | Card facts, notices, trace labels (15, 600) |
| `--t-fine` | 12.5–13.5 / 1.4 | body 400 | Times, fine print |
| `--t-label` | 11.5–12 / 1.4, +.06em, upper | mono 500 | Eyebrows, voice status, dividers |
| `--t-code` | 11.5 / 1.5 | mono 400 | Tool names in the trace |

Minimum text size is 11.5px (mono labels only). Body text never goes below 13px.

**Centring Anek.** The font draws its capitals about .17em above the middle of its line box, so `align-items: center` leaves the words too high beside an icon or in a fixed-height box. Correct it with one token, `--cap-shift: .17em` (it is in `em`, so it follows each element's own font size):

| Where | Correction |
|---|---|
| An icon beside body text (ticks, clock, marks, alert, chevron) | Centre the icon on the text's first line, then on the icon: `translate: 0 calc(-1 * var(--cap-shift))` |
| Words beside a taller tile (wordmark, "GENIE") | On the words: `translate: 0 var(--cap-shift)` |
| Words alone in a fixed-height box (inputs, selects, choice chips, pills) | `padding-top: calc(2 * var(--cap-shift))` |
| Small chips with even padding | Add `--cap-shift` to the top padding and take it from the bottom |
| Labels that already use `text-box: trim-both cap alphabetic` (buttons, "Type instead", the language button, "Picks on the board") | None; they are centred |

Mono text (IBM Plex Mono) needs no correction.

### 1.3 Spacing

`--s1` 4px · `--s2` 8px · `--s3` 12px · `--s4` 16px · `--s5` 20px · `--s6` 24px · `--s7` 32px · `--s8` 48px.

Layout padding: chat log 24px (16px on phones); board 32px; dock 12/24/16px (8/16/12px on phones); cards 12–24px as in each spec.

### 1.4 Radius, borders, shadows

| Token | Value | Used for |
|---|---|---|
| `--r` | 10px | Buttons, inputs, notices, small boxes |
| `--r-lg` | 16px | Cards, bill, tracker, hold strip |
| `--r-chip` | 6px | Chips |
| `--r-pill` | 999px | Address pill, "Picks on the board" pill, avatar |
| `--bw` | 1px | Card and divider borders (`--line`), input borders (`--line-strong`) |
| `--bw-strong` | 1.5px | Outline buttons and the over-limit box |
| `--focus` | `3px solid var(--lime)`, offset 2px | Every focusable element, via `:focus-visible` |

**No shadows.** Elevation is shown by surface colour (`--bg` < `--surface` < `--surface-2`) and a 1px line. The only overlay is the sticky header, dock and tray, which use a solid background and a top or bottom border.

### 1.5 Motion

| Token | Value |
|---|---|
| `--spring` | `cubic-bezier(.2,.9,.25,1.15)`: things arriving (morph, tray in) |
| `--settle` | `cubic-bezier(.3,.7,.2,1)`: things coming to rest (genie parts, shrink, mic return) |
| `--d-fast` | 180ms: fades, caption words |
| base (not a property) | 250–300ms: messages and cards entering (`up`: opacity 0→1, translateY 12px→0, ease-out) |
| move (not a property) | 380–480ms: genie poses, morph, shrink |

Rules: animate `transform` and `opacity` only. Every loop is under 2 s. With `prefers-reduced-motion: reduce`, every animation and transition is removed (`animation: none; transition: none`). Pose changes become a 100ms opacity swap, and the yes-hold bar steps down in thirds. Nothing that carries meaning depends on motion.

### 1.6 Layout and breakpoints

| Name | Width | What changes |
|---|---|---|
| wide | > 1240px | Header shows profile chips. Chat column 440px, board fills the rest. |
| laptop | 901–1240px | Chips hidden. Chat column 380px. Tray items hidden (count and total only); the count opens the tray panel. |
| phone | ≤ 900px | One column. The board is hidden; picks, bill and tracker sit inline in the chat. Header 56px. The dock is sticky at the bottom. The tray becomes a 52px bar above the composer. |
| small | ≤ 400px | Tracker labels 11.5px. |
| tiny | ≤ 360px | Genie 136px; band icon hidden. |

The bill follows the board's width, not the window's (a container query): two columns from 540px of board, one below. In practice that is two columns from a window of about 985px.

Header height: `--header` 60px (56px on phones), sticky. Layers (`z-index`): header 30, dock 20, board tray 5. Everything must work from 320px wide and at 200% zoom with no sideways scroll.

## 2. Shared components

All interactive elements are native elements (`button`, `a`, `input`, `select`, `textarea`). Minimum target 44 × 44px. Disabled controls use `aria-disabled="true"` when they must stay focusable to explain themselves (the busy mic), and `disabled` otherwise.

### 2.1 Button

| Variant | Size | Look | Used for |
|---|---|---|---|
| `primary` | min-height 60 (`lg`), 52 (`md`), 44 (`sm`); padding 0 16px | `--lime` fill, `--ink` text, `.cond` 24 / 21 / 19px | Yes on the bill (lg), Send now (md), Add to tray (sm), Create account, Save |
| `secondary` | 52 (`md`), 44 (`sm`) | Transparent, 1.5px `--line-strong` border, `--text` 600 16px | No / Change something, Copy, Create a token, Log out |
| `strong-outline` | 52 | Transparent, 1.5px `--text` border, 700 17px | Cancel in the yes hold, Try again |
| `danger` | 48 | Transparent, 1.5px `--danger` border, `--danger` text 600 | Cancel order |
| `pill` | 44, radius pill | 1px `--line-strong` border, 600 | "Picks on the board", "Log in", "Back to chat". The address pill and the 44px avatar are filled `--surface-2` instead |
| `icon` | 52–60 square or circle | Mic: lime circle 60 (56 on phones); Send: 52, 1px border | Composer |
| `quiet` | 44 | Text only, 600; links are underlined, buttons are not | Discard in the profile save bar, inline links |

States, for every variant:

| State | Change |
|---|---|
| Hover (pointer only) | primary → `--lime-press`; outline variants → background `--surface-2`; pill → `--surface-2` |
| Focus-visible | `--focus` ring, offset 2px. Never removed. |
| Active (pressed) | primary → `--lime-press`; others → `--surface-2`. No scale. |
| Disabled | Opacity .45, `cursor: not-allowed`. Keep the label. |
| Loading | Keeps its width; label becomes the -ing form ("Placing order…", "Saving…"); `aria-busy="true"`; not clickable; no spinner. |
| Done (toggles) | Add to tray becomes "In tray" with a check: transparent, 1.5px `--line-strong` border, `--text`. |

### 2.2 Text input

`min-height: 52px; padding: 0 16px; border: 1px solid var(--line-strong); border-radius: var(--r); background: var(--bg); color: var(--text); font-size: 17px`. Placeholder `--muted`. The label sits above in 14px 600 `--text`, gap 6px. Help text below in 13.5px `--muted`.

| State | Change |
|---|---|
| Hover | Border `--muted` |
| Focus | `--focus` ring; border stays |
| Filled | No change |
| Error | Border 1.5px `--danger`; message below: alert icon + text, 14px `--text` (icon `--danger`); `aria-invalid="true"` and `aria-describedby` pointing at the message |
| Disabled | Opacity .45 |
| Read-only (token box) | `--surface-2` fill, mono 14px, no border change |

Numbers (budget, time cap) use `inputmode="numeric"` with a prefix (₹) or suffix ("min") inside the box in `--muted`.

### 2.3 Select

Same box as the input, with a 16px chevron at the right (`--muted`) and `appearance: none`. Native `<select>`, so phones get their own picker. States as the input. Used for: city.

### 2.4 Chip

| Variant | Look | Used for |
|---|---|---|
| `fact` (static) | 1px `--line-strong`, radius 6, padding 3px 10px, 14px 600 (13px on phones) | Applied filters under a reply ("Veg", "No peanut", "Under ₹300 all-in"), profile chips in the header |
| `choice` (toggle) | A real radio or checkbox input, visually hidden over its label; 44px high, padding 0 14px, radius 10, 1px `--line-strong`, 16px 600 | Sign-up and profile: diet, allergies |
| `choice`, selected | `--lime` fill, `--ink` text, a check icon before the word, border none | |

Choice chips: hover `--surface-2`; focus ring; disabled .45. A group of choice chips is a `fieldset` with a `legend`. Single-choice groups (diet) use `role="radiogroup"` with radio inputs styled as chips; multi-choice (allergies) use checkboxes styled as chips.

### 2.5 Marks

- **Diet mark**: 16 × 16 SVG, white backing square with a 1.6px `--veg` outline and a filled circle (r 3.6), followed by the word "Veg" (600). Non-veg and egg follow `direction.md` 2.1. `aria-hidden` on the SVG; the word is the label.
- **Spice bar**: five 12 × 8 cells, radius 2, 1.5px `--text` border, filled `--text` up to the level, then "Spice 3/5" in words. The cells are `aria-hidden`.
- **Check**: 16px stroke icon in `--text`, then the words ("No peanut"). Never colour alone.
- **Block**: circle-slash icon in `--danger`, then words ("Blocked: contains dairy (your allergy)").
- **Time**: 14–16px clock icon, then "19 min".

### 2.6 Notice

| Variant | Look | Used for |
|---|---|---|
| `inline` | Icon + text, 14.5px; `--muted` for information, `--text` with a `--danger` icon for a problem | Under the composer: mic blocked, Genie still answering |
| `box` | 1.5px `--danger` border, radius 10, padding 10px 12px, icon + 15px text | Over-limit on the bill; form-level errors |
| `reply error` | Genie's reply text in `--danger` | AI service busy, rate limit |
| `voice` | 15px `--text` in the stage, optional Try again button | Notices after Genie heard something |

Every notice is announced through one polite `role="status"` region. Form-level errors use `role="alert"` once, on submit.

### 2.7 Card

`background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg)`. No shadow, no hover lift. Variants: dish card (`specs/dish-tile.md`), bill, tracker, trace (`--bg` fill, radius 10), account panels. Cards that are not interactive have no hover state.

### 2.8 Tray bar

| Where | Look |
|---|---|
| Board (wide and laptop) | Sticky to the bottom of the board. `--surface-2`, top border 1px `--line-strong`, padding 12px 32px. Grid: title ("TRAY", 30px display, with "{restaurant} · {n} items" in 13.5px `--muted`) · items with quantity steppers · total (40px display) with the "₹x + ₹y GST + ₹30 delivery" line and the state ("Not ordered yet", "Waiting for your yes", "Ordered"). Enters with `trayin` (translateY 100% → 0, 320ms `--spring`). |
| Phone | A 52px button above the composer: "TRAY" · "{n} item(s) · {restaurant}" with the state in `--muted` · total 28px. Opens the cart panel (`specs/chat.md`). Hidden while Genie is large, shown when small. The state is in words only here; the lime blip is in the panel and on the board. |

States: empty (not shown), has items, waiting for a yes (lime blip + "Waiting for your yes"), ordered (check + "Ordered"), one-restaurant conflict (message on the card that was tapped, not on the tray).

The panel (from the phone bar, or from the count at 901–1240px) sits on a `rgba(0,0,0,.6)` backdrop. In it, and on the board, line prices are right-aligned in a column at least 4.5ch wide, so the steppers line up from row to row.

## 3. Icons and logo

Stroke icons, 24 view box, 2px stroke, round caps and joins, `currentColor`: check, block, alert, clock, pin, mic, send/arrow, keyboard, plus, minus, trash, copy, chevron. The logo tile is a lime rounded square (radius 9 at 34px) with the ink twig. The genie is specified in `specs/genie-voice.md` and drawn in `assets/genie.svg`.
