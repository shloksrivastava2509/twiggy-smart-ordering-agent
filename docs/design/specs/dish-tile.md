# Spec: dish card (compact, name-only, optional photo)

Status: final for build, 23 Dec 2026. The owner approved the name-only card and asked for it shorter; this is the shorter version. Updated 24 Dec 2026 after design QA of the build.
Reference build: `docs/design/previews/genie-demo.html` (`tileHTML`, CSS `.tile`, `.t-*`, `.tbody`). Stills: `genie-screens.html` F1 and F2. Tokens: `system.md`.

## 1. Goal

The user is choosing one of up to three dishes Genie picked. They should notice the dish name first and the all-in price second. On a phone, one whole card and a clear part of the next must fit above the dock, so the choice can be compared without scrolling back and forth.

## 2. Layout

```
article.tile        --surface, 1px --line, radius 16, padding 12px 14px 14px; flex column, gap 6px
├─ .t-top           flex, space-between, baseline
│  ├─ .t-eye        "01  STREET FOOD"   mono 500 11.5px/1.4, +.06em, upper, --muted; the number in --text
│  └─ .t-price      "₹150 ALL-IN"       display 28px, line-height 1; "ALL-IN" mono 500 11.5px --muted
├─ h3.t-name        "PAV BHAJI"         display 40px/0.9 on the board, 36px inline on phones; full width
│    └─ small       "REGULAR"           inline after the name: mono 500 12px, +.06em, --muted, margin-left 8px
└─ .tbody           flex column, gap 6px
   ├─ .trest        "Dragon Kitchen 69 · 4.0 rating · ⏱ 19 min"      14px/1.4 --muted, wraps in two groups
   ├─ .tfacts       "▣ Veg   ▮▮▮▯▯ Spice 3/5"                       14.5px/1.4, 600
   ├─ .tall         "Contains gluten, dairy · ✓ No peanut"           14px/1.4 (allergens 600)
   ├─ .tmsg         one-restaurant message, only when shown           13.5px --danger, role=status
   └─ button.tadd   "ADD TO TRAY"                                     44px, full width, margin-top auto
```

- The name has the whole card width, so every dish name in the S1–S7 examples fits on one line at 375px (measured: "Paneer Butter Masala" 289px and "Veg Hakka Noodles" + "LARGE" 293px, in a 313px content box).
- `text-wrap: balance; overflow-wrap: break-word; hyphens: none` on the name. The last bracketed part of the data name, the size or variant ("(Regular)", "(Large)"), moves to the `small` without brackets; other brackets stay ("Veg Thali (Coastal)").
- The restaurant line is two groups: "{restaurant} ·" and, kept together, "{rating} rating · ⏱ {eta} min". When a long restaurant name fills the line (seen at 1024px, with 4 of the 120 restaurants), the second group moves down as one, so no line starts with a dot.
- Board: `.tiles` is `repeat(auto-fill, minmax(260px, 1fr))`, gap 16px; cards in a row stretch to the tallest, so Add to tray lines up.
- Phone (≤ 900px): one column, inside the chat; name 36px.

### What moved or merged

1. **Removed:** the "₹114 + ₹6 GST + ₹30 delivery" line. The bill shows the split; the card keeps the all-in price.
2. **Merged:** head and body are one block, with no divider line and no second set of padding.
3. **Merged:** restaurant, rating and time are one line; the facts row keeps the veg mark and the spice bar.
4. **Moved:** the variant ("REGULAR") sits inline after the name instead of on its own line.
5. **Moved:** the price is on the eyebrow row, so the name gets the full width (36px on phones) and stops wrapping.
6. **Smaller:** Add to tray is 44px (was 48), still full width.

Measured (Chrome, fonts loaded):

| Width | Before (name-only, 23 Dec) | Now |
|---|---|---|
| 375, Pav Bhaji | 307 | **228** |
| 375, Chole Bhature (Regular) | 330 | **228** |
| 320, Schezwan Fried Rice (name wraps) | — | 260 |
| 1440 board, a row of three | 377 | 269 (Schezwan Fried Rice wraps at 40px) |

At 375 × 812 with the small genie's dock (120px high) and the results scrolled to the first card, two whole cards and two thirds of the third are in view.

## 3. Components

Reuses the system's card, diet mark, spice bar, check mark and `primary sm` button (`system.md` 2.1, 2.5, 2.7). No new tokens.

## 4. States

| State | What changes |
|---|---|
| Default | As above |
| Hover | None on the card; Add to tray turns `--lime-press` |
| Focus | On Add to tray: the 3px `--lime` ring, offset 2px |
| Added | The button becomes "In tray" with a check (`aria-label` "{dish} is in your tray"); transparent, 1.5px `--line-strong`. The tray updates. **No chat message is sent**: the card changes the cart directly through `/api/cart`. |
| Pressed again while "In tray" | Nothing changes. Quantity is changed with + and − in the cart panel (`specs/chat.md`) |
| Other restaurant in the cart | Nothing is added. The message shows on this card: "Your tray has dishes from Tadka Express 33. One restaurant per order." (`role="status"`) |
| Adding (request in flight) | Button keeps its width, reads "Adding…", `aria-busy` |
| Add failed | The message line shows the API's error text; the button returns to Add to tray |
| Restaurant closed | No card: search returns open restaurants only (`lib/domain/search.ts:520`). A closed restaurant named in the request gets Genie's line instead (`:441`). |
| No variant | No `small` |
| Long name | Wraps to two balanced lines; never truncated |
| No allergens | "No listed allergens" |

### Photo variant (optional, off by default)

- `figure.t-photo` first in the card, margin-bottom 4px: 16:9 image, radius 10, `object-fit: cover`, with `width` and `height` set (no layout shift).
- Caption under it: "Representative photo · Credit: {name}, {licence}", 12px/1.4 `--muted`. Alt text "Representative photo of {dish name in lower case}".
- Shown only with a licensed photo the owner has approved. The photo never signals diet; the veg mark and allergen words stay.
- Adds about 190px at 375px, so it is a laptop-board option first.

## 5. Copy

Eyebrow: pick number and cuisine ("02 NORTH INDIAN"). Price: "₹223" + "ALL-IN" (dish price + 5% GST, rounded + ₹30 delivery, for one portion). Restaurant line: "{restaurant} · {rating} rating · {eta} min". Allergens: "Contains {list}" + "No {avoided allergen}" per profile allergen. Button: "Add to tray" / "In tray".

## 6. Motion

Cards enter with `up` (opacity 0 → 1, translateY 12px → 0, 300ms ease-out), the 2nd and 3rd delayed 50ms and 100ms. Reduced motion: they appear at once.

## 7. Accessibility

- `article` with an `h3` name, so a screen reader can move card to card by heading; the variant is read after a hidden ", " ("Chole Bhature, Regular").
- Add to tray has `aria-label` "Add {dish} from {restaurant}". Reading order matches the visual order: "01, Street Food, ₹150 all-in, Pav Bhaji, Dragon Kitchen 69, 4.0 rating, 19 min, Veg, Spice 3/5, Contains gluten, dairy, No peanut, Add to tray".
- The spice cells and the diet-mark SVG are `aria-hidden`; their words are read.
- Contrast on `--surface`: text 16.5:1, muted 7.4:1; ink on lime 15.0:1. The Add button is 44px high and full width.

## 8. Intent

Must survive: the name as the largest thing on the card with nothing behind it; the all-in price at the top; the veg mark with its word, the allergen words and the "No peanut" check; one card and part of the next in view on a phone. Flexible: the name size between 34 and 44px, and the order of the facts line.
