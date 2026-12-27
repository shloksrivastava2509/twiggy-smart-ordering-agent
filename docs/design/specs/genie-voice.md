# Spec: Genie voice (stage, band, genie button)

Status: final for build, 23 Dec 2026. The owner approved the flow and asked for a more genie-like character; this is the revised character (sketch A). Updated 24 Dec 2026 after design QA of the build.
Reference build: `docs/design/previews/genie-demo.html` (all values below are taken from it). Stills: `genie-screens.html` F3 to F16. Character and poses: `docs/design/assets/genie.svg`.
Plan: `docs/design/genie-voice-plan.md`. Its lead amendments G1 to G5 apply. Machine: `components/voice/genie-machine.ts`.

## 1. Goal

The user wants to say what they want and see the answer. When they press the mic, it becomes Genie, who listens, thinks, then shrinks out of the way so the answer is the biggest thing on screen. They should notice first that Genie is listening, and what it has heard so far.

Two gestures cover everything: **tap Genie** to talk (or to finish talking), **tap anywhere else** to go back to typing.

## 2. Layout

The dock is the existing composer area. In voice mode the composer and its note are hidden and the stage takes their place in the same dock:

```
.stage  grid: columns minmax(0,1fr) auto
        areas "cap cap" / "words gen" / "band gen"; column gap 16px, row gap 12px; align-items end
  .cap    the caption (at most five lines), or the yes-hold strip (full width)
  .words  status line and hint (or a notice)
  .band   button "Type instead" / "Tap here to type", min-height 56px, full width of its column
  .gbtn   the genie button, bottom-aligned, to the right of words and band
```

| Width | Genie, large | Genie, small (button) | Notes |
|---|---|---|---|
| > 900px (chat column 440px, 380px under 1240px) | 200 × 200 | 56 × 84 button; figure drawn at 84px (scale .42) | Answers go on the board, so the stage never covers them. In the 380px column the band's icon is hidden and the status words may take two lines beside the large genie; accepted, because a smaller genie (152px, tried) does not save the line |
| ≤ 900px (phone) | 160 × 160 | 56 × 84; figure scale .525 | Dock is `position: sticky; bottom: 0`; the answer scrolls above it |
| ≤ 360px | 136 × 136 | 56 × 84; figure scale .62 | Band icon hidden so "Type instead" fits |

- Small is the whole genie, arms folded, standing in its handi, 84px tall. It needs the height to read as a genie; it fits in the dock's two rows (status line + 56px band), so the dock does not grow. Measured at 375 × 812: minimised dock 120px.
- While it grows out of the mic, the figure passes the right edge of a phone by about 23px. The dock clips it (`overflow-x: clip`); without that the page widens and the dock drops below the screen for about 200ms.
- The genie figure (`.gfig`) is absolutely positioned at the bottom centre of the button, `transform-origin: 50% 100%`, `pointer-events: none`. Only `.gbtn` takes taps.
- On phones the yes hold uses the small genie, hides the status words and the tray bar, and scrolls the bill so its total sits 12px above the dock. Measured at 375 × 812: the total fully visible above the strip.
- The genie never sits over the answer: it lives inside the dock, which is in the page flow (laptop) or sticky at the bottom with the log scrolling above (phone). Checked at 320, 375 and 1440 with no sideways scroll.

## 3. Components

| Component | Reuse or new | Notes |
|---|---|---|
| `Composer` | Existing (T15), gains `mode: 'text' \| 'voice'` | In voice mode `GenieStage` replaces it in the same dock |
| `.field`, `.mic`, `.send`, `.tnote` | Existing | `.mic` gains the disabled look below |
| `GenieStage` | New | `.cap`, `.words`, `.band`, `.gbtn`, hold strip, notices |
| `GenieCharacter` | New | One inline SVG; the pose is `data-pose` on the `svg`; parts never change |
| Tool trace, tiles, bill, tracker | Existing | Unchanged; the stage only points at them |

### The character

A genie of our own: a lime figure with broad shoulders that narrow into an S-shaped smoky tail, curling out of a steel handi; arms folded across the chest when idle; a topknot tied with a dark band; brows that carry the expression. No lamp, turban, vest, earring, goatee, beard, blue skin, sparkles or orb. Three sketches were compared in `previews/genie-sketches.html`; this is A.

One SVG, view box 0 0 200 200: 20 shapes plus 3 dots.
- **Figure (14):** body with tail, smoke curl, head, topknot lock, topknot band, 2 brows, 2 eyes, mouth, and two segments per arm (upper arm, forearm).
- **Handi (4):** belly with a narrow neck, shaded side, turned band, flared rim.
- **Lid (2):** dome and knob. The lid is the mic: same lime, same spot.

Colours are tokens only:
- `--lime`: body, arms, topknot and lid.
- `--ink`: face, topknot band, the arm outline (3, `paint-order: stroke`, so lime is never a thin line) and the handi band.
- `--text`: handi and dots. `--muted`: the handi's shaded side.

The figure is clipped at y = 144, so the tail disappears behind the rim.

All parts use `transform-box: view-box`. The forearm is a child of its upper arm, so its rotation is relative to the upper arm. Pivots:

| Part | Pivot | Part | Pivot |
|---|---|---|---|
| genie (whole) | 100 146 | mouth | 100 50 |
| head | 100 64 | topknot | 100 20 |
| brow L / R | 92 33 / 108 33 | lid | 100 139 |
| upper arm L / R | 76 74 / 124 74 | dots | 156 29 |
| forearm L / R | 76 91 / 124 91 | | |

At rest the brows are rotated −8° and 8°. Poses (anything not listed is at rest):

| Pose | genie | arm L: upper, fore | arm R: upper, fore | head | face |
|---|---|---|---|---|---|
| `closed` | translate(0, 40) scale .4, opacity 0 | | | | lid on |
| `rise` | translate(0, 40) scale .55 | 10°, 0 | −10°, 0 | | mouth .6 × .5; lid translate(−10, −26) rotate −18° |
| `rise2` | translate(0, 14) scale .85 | 40°, −20° | −40°, 20° | | eyes −2y; mouth .7 × .6; lid gone |
| `listening` (hand to ear, hand on hip) | rotate −7° | 120°, 86° | −38°, 92° | −10° | eyes −3x; brow L up 2 and −14°, brow R 4°; mouth .6 × .55 |
| `hold` | as listening | as listening | as listening | −10° | eyes (−3, 3), looking at the strip |
| `thinking` (hand at chin, arm across) | rotate 4° | −12°, −74° | 20°, 132° | 7° | eyes (3, −4); brow L down 1 and 0°, brow R up 4 and −10°; mouth .45 × .4; dots shown |
| `small` (arms folded) | rest | −14°, −68° | 14°, 84° | | mouth .85 × .8 |
| `speaking` | as small | as small | as small | | mouth .75 × .95, with the talk loop |
| `sorry` (hands together, head down) | translate(0, 12) | 8°, −55° | −8°, 55° | 9° | topknot 25°; eyes +3y; brows inner ends up (−16°, 16°), down 1; mouth translate(0, 3) scale .6 × −.5 (a frown) |

There is no `shrinking` pose. The figure goes from thinking straight to `small` while it scales down (section 6), as in the approved demo.

Listening and thinking differ in silhouette: listening is wide, with one arm up beside the head and the other on the hip; thinking is narrow, with both arms in front of the body and the dots above. The silhouette check is in `previews/genie-sketches.html`.

## 4. States

| State | Pose | Status words (mono, upper) | Hint | Band | Genie `aria-label` | Tap Genie | Tap anywhere else, or Esc |
|---|---|---|---|---|---|---|---|
| Text, idle | (mic) | | | | | (mic) opens voice | |
| Text, busy (reply still coming) | (mic, disabled) | | | | | Mic does nothing | |
| Waking | rise → rise2 | Getting the mic ready | | Type instead | Genie is listening. Press to finish | Announces "Getting the mic ready." | Text, words heard so far in the box |
| Listening | listening | ● Listening · English / Hindi | Tap Genie when you’re done | Type instead | Genie is listening. Press to finish | Finish: send what was heard | Text, words heard so far in the box, not sent |
| Yes hold | hold (laptop), small (phone) | Nothing is sent yet (laptop) | Tap anywhere else to stop and type | Type instead | Genie heard yes. Use Cancel or Send now | Nothing | Cancels the send; text, the yes in the box |
| Thinking | thinking | Genie is thinking | The answer appears above | Type instead | Genie is thinking | "Still thinking" | Text, with the busy mic until the reply lands |
| Minimised | small | Tap Genie to talk → | | Tap here to type | Talk to Genie again | Listen again | Text, empty box |
| Speaking | speaking, then small after 2.6 s | Speaking · tap Genie to talk | | Tap here to type | Talk to Genie again | Stops speech, listens | Text; speech stops |
| Notice after hearing | sorry | (the notice, 15px, `--text`) | | Tap here to type | Talk to Genie again | Try again | Text |
| Reply failed | sorry | I couldn’t answer that. + Try again button, when it is safe to resend. The route’s own words are in the chat, once | | Tap here to type | Talk to Genie again | Listen again | Text |

A key that types a character while minimised goes to text and puts that character in the box. Space does not: it presses buttons and scrolls. Scroll, drag over 8px and text selection are not taps. Links, buttons and form controls keep their own jobs (G2): Add to tray, Yes, No, Cancel order all work in voice mode without leaving it.

### Rules added during this task

- **Mic closed while Genie answers.** If the user goes back to text while a reply is still coming, the reply keeps coming. The mic stays in place but is disabled: `aria-disabled="true"` (not `disabled`, so it stays focusable and explains itself), background `--surface-2`, icon `--muted`, inset 1.5px `--line`, `cursor: not-allowed`. Send is disabled. The note under the composer says: "Genie is still answering. The mic opens when the reply is done." When the reply lands the mic returns and the status region says "Genie replied. The mic is ready." A press on the disabled mic opens nothing; it shows the note again and announces it. (F16)
- **Wrong-amount yes.** The hold appears only for a plain yes ("haan", "yes", "ok") or a yes whose every amount equals the pending total (`needsYesHold`, `components/voice/voice-text.ts:64-69`). "yes, 999" on a ₹2,424 bill is sent at once as an ordinary message. The tool refuses it with `SECOND_CONFIRMATION_MISMATCH` (`lib/domain/checkout.ts:305-311`), nothing is ordered, and Genie says: "The total is ₹2,424, not ₹999. Nothing was ordered. Say 'yes, 2424' to confirm." (F9b)
- **Page hidden** (tab switch, phone lock) while waking, listening or in the hold: the mic stops, nothing is sent, and the app goes to text with the words heard so far in the box. While thinking, the reply carries on.

## 5. Copy

| Where | Text |
|---|---|
| Hold, normal | Heard: ‘haan’. Placing your ₹269 order in 3 |
| Hold, first yes above the limit | Heard: ‘haan’. Sending your yes for ₹2,424 in 3 |
| Hold, yes with the total | Heard: ‘yes, 2424’. Placing your ₹2,424 order in 3 |
| Hold buttons | Cancel · Send now |
| Reply failed (beside Genie) | I couldn’t answer that. |
| After Cancel | Not sent. Nothing was ordered. |
| Above the limit (Genie) | That’s ₹2,424, above your ₹2,000 limit. Say ‘yes, 2424’ to confirm. |
| Mic blocked (text mode) | Microphone is blocked. Allow it in your browser’s site settings, or type here. |
| No mic (text mode) | No microphone found. You can type instead. |
| Nothing heard | I didn’t catch that. Tap me to try again. |
| Voice failed | Voice isn’t working right now. Tap me to try again, or tap here to type. |
| AI busy (in the chat, and announced) | Genie’s AI service is busy or not responding right now. Please try again in a minute. (from `lib/genie/agent.ts:130-141`; the 429 text is used when the route returns it) |
| Busy mic | Genie is still answering. The mic opens when the reply is done. |
| Back to text, with words | Back to typing. Your words are in the box, not sent. (announced) |

The hold line wraps in balanced lines (`text-wrap: balance`), so the countdown number never stands alone.

The second hold line ("Sending your yes for ₹X") is used for every yes that will not place the order. The first yes above the limit does not place an order: the tool always refuses it with `SECOND_CONFIRMATION_REQUIRED` and Genie asks for the amount.

## 6. Motion

Transform and opacity only. Every loop is under 2 s.

| Trigger | What moves | Duration, easing | Reduced motion |
|---|---|---|---|
| Mic tap (text → voice) | `.gfig` from the mic’s box to its place: translate + scale (FLIP; start scale = min(1, mic width ÷ (84 × size ÷ 200))) | 480ms `--spring` cubic-bezier(.2,.9,.25,1.15) | No FLIP; the stage appears with the listening pose |
| Same | Pose `rise` at 110ms, `rise2` at 290ms, `listening` at 560ms | Part transitions below | Listening pose after 300ms |
| Pose change | genie: transform .42s `--spring`, opacity .18s linear; arms, head, topknot .38s `--settle` cubic-bezier(.3,.7,.2,1); eyes, mouth .25s `--settle`; lid .4s `--settle`, opacity .3s; dots opacity .2s | | 100ms opacity cross-fade, no transforms in motion |
| Listening | `g-pulse`: scale 1 → 1.035 → 1 | 1.6s ease-in-out, loop | Off |
| Status dot | `blip`: opacity 1 → .3 → 1 | 1.2s ease-in-out, loop | Off |
| Caption words | each new word fades in | .18s ease-out | Off; words still arrive |
| Thinking | `g-bob` translateY 0 → −3px; dots `g-spin` 360° | 1.8s ease-in-out; 1.8s linear | Off; dots still |
| Answer ready (shrink) | `.gfig` FLIP from the large box to the 56 × 84 button | 440ms `--settle` | No FLIP; small pose appears |
| Small | `g-bob` | 1.8s ease-in-out | Off |
| Speaking | mouth `g-talk` scaleY .35 → 1.25 | .36s ease-in-out, alternate | Off; mouth open and still |
| Yes hold | bar `drain` scaleX 1 → 0 | 3s linear | Bar steps to 2/3, 1/3 with the count |
| Back to text | pose `closed` (genie sinks, lid closes), then the mic returns with `micpop` scale .6 → 1 + opacity | 240ms, then .2s `--settle` | Immediate |

Timers in the demo: words every 300ms; final 1s after the last word. The demo’s silence timeout is 2.6s; the product waits 8s for the first words, finishes 3s after the last new words, and stops at 20s.

## 7. Accessibility

- `.gbtn` is a `button` whose `aria-label` follows the state (table in section 4). `.band` is a `button` named by its visible words, with no `aria-label`, so voice control can press what it reads (WCAG 2.5.3). Hold buttons are real buttons, 52px high.
- Targets: band 56px high; genie 56 × 84 when small, 136 to 200px when large; Try again 44px; mic 56 to 60px.
- Focus: mic press moves focus to the genie button. Going back to text moves focus to the text box. Visible focus is the existing 3px `--lime` outline, offset 2px.
- Keyboard: Enter or Space on the genie acts as a tap. Esc in any voice state does what a tap elsewhere does. A printable key while minimised goes to text with that key.
- Announcements go to one `role="status"` region: "Listening, English. Tap Genie when you’re done.", "Heard: {words}", the hold line with "3 seconds. Cancel or Send now.", "Genie replied. Tap Genie to talk.", each notice, "Back to typing." The live caption is `aria-hidden` while it streams, so words are not read one by one; the final text is announced once.
- The caption has `lang="hi"` or `lang="hi-Latn"` as spoken. The conversation is `role="log"`.
- Contrast on `--surface`: `--text` 16.5:1, `--muted` 7.4:1, `--danger` 8.0:1; ink on lime 15.0:1. The disabled mic relies on its words, not its colour.
- Reduced motion follows `prefers-reduced-motion: reduce` (section 6).

## 8. Intent

Must survive:
- The mic and the genie are one object: it grows out of the mic’s spot and sinks back into it.
- Thinking and small are the same creature as listening, not new icons.
- The small genie, arms folded, sits beside "Tap here to type" in the dock and never over the answer.
- Every state has words; the yes hold always shows Cancel and Send now.
- The busy mic rule and the wrong-amount rule above.

Flexible if costly: the exact pose angles; the FLIP on the shrink (a cross-fade is acceptable); the caption’s soft last two words; the speaking loop.
