# Genie voice and dish tiles: plan for the designer and the frontend-coder

Status: reviewed by the lead. Written 23 Dec 2026. Feature freeze is the end of 26 Dec.
Labels: **[Owner]** marks what the owner asked for. **[Planner]** marks a decision made to fill a gap, which the lead or owner may override.

## Lead amendments (these override the rest)

- **G1. "Beside the genie" means any empty space on the screen,** as the owner said, and not only the dock band (replaces D7 and "beside" in section 2). A tap on empty space or on plain text returns to text mode in every voice state. The labelled "Type instead" band stays, because it is visible and works by keyboard.
- **G2. Controls keep their own job.** A tap on a button, link or input does that job and does not change the mode. Scrolling, dragging and selecting text are not taps.
- **G3. The yes hold also covers a yes with an amount** ("yes, 2150"), which places an order above the limit.
- **G4. During the yes hold, a tap on empty space cancels the send.** Nothing is sent unless the 3 seconds pass or Send now is tapped.
- **G5. Example facts are checked against `data/` before they are drawn,** including F9, F10 and F12.

## 1. Decisions

| # | Decision | Source |
|---|---|---|
| D1 | Night Board (Direction C) is the approved direction. It is dark, and the UI has one theme. | [Owner] |
| D2 | No coloured panel sits behind a dish name. A tile shows either the dish name alone or a photo of the dish with its name. | [Owner] |
| D3 | The name-only tile is the default and must look finished by itself. A photo is an optional extra for each of the 46 base dishes. It is used only if a properly licensed image exists and the owner approves the download. A photo is always captioned "Representative photo", because one image serves many restaurants. | [Planner] |
| D4 | The eight cuisine colour tokens are deleted. The cuisine stays as a written label. | [Planner] |
| D5 | Diet marks (veg, non-veg, egg), allergen words, "No peanut" checks and the spice bar stay exactly as before. They are safety information and they were never inside the colour panel. | [Planner] |
| D6 | Tapping the mic turns it into a genie that listens. While Genie works, the genie thinks. When the reply is done, the genie shrinks and the reply is shown. Tapping the genie talks again. Tapping beside it goes back to typing. | [Owner] |
| D7 | "Beside the genie" means the dock band: the strip where the text box normally sits. It is a real, full-width button labelled "Type instead", with the genie on top of it. Taps anywhere else (dish tiles, the Yes button, the board, empty space in the chat) do their usual job or nothing at all. They never switch back to text. | [Planner] |
| D8 | The genie is Twiggy's own character, drawn in SVG and animated with CSS (transform and opacity only). No animation library is used. | [Owner] + [Planner] |
| D9 | Every genie state also has words in a status line. The picture is never the only signal. | [Planner] |
| D10 | Voice sends ordinary chat messages. There is no server or route change. | [Planner] |
| D11 | Spoken yes hold: if Genie is waiting for a yes on a bill and the transcript is a plain yes, the app shows "Heard: 'haan'. Placing your ₹269 order" for 3 seconds, with Cancel and Send now, before sending. Typed yes is unchanged. | [Planner] |
| D12 | The microphone opens only when the user taps the genie (push to talk). It never reopens by itself after Genie speaks, so Genie's own voice cannot be heard by the microphone. | [Planner] |

## 2. Genie state machine

**What runs in each state.** "Mic" is speech recognition, "Request" is the `/api/chat` stream, and "Speech" is speech output.

| State | What the user sees (words in quotes) | Mic | Request | Speech |
|---|---|---|---|---|
| `text` | The normal composer: text box, language toggle and a 56–60px lime mic button | off | maybe (a typed turn) | off |
| `waking` | The mic button morphs into the genie rising, then the stage opens. Status: "Getting the mic ready". If the browser prompt is showing: "Allow the microphone to talk to Genie" | starting | none | cancelled |
| `listening` | Expanded genie, listening pose, with a caption of live words under it (unsettled words in grey). Status: "Listening · English" or "Listening · Hindi". Hint: "Tap Genie when you're done" | on | none | off |
| `holdingYes` | Expanded genie. Strip: "Heard: 'haan'. Placing your ₹269 order in 3", with Cancel and Send now | off | none | off |
| `thinking` | Expanded genie, thinking pose. Status: "Genie is thinking". The trace rows and the reply stream into the chat above the stage, which never covers them | off | running | off |
| `minimised` | A 56px genie in the dock band, with the reply visible in the chat or on the board. Status: "Tap Genie to talk" on one side, "Tap here to type" on the other | off | none | maybe (`speaking` sub-state: "Genie is speaking · tap Genie to talk") |
| `minimised` + notice | As above, plus one notice line (see the error rows below) | off | none | off |

**Transitions.** In this table, "beside" means the "Type instead" band button or the Esc key.

| From | Trigger | To, and effects |
|---|---|---|
| `text` | Tap the mic (only if the browser supports speech recognition) | `waking`. In the same click handler: cancel speech output and call `recognition.start()`. Moves focus to the genie button. |
| `waking` | Recognition `start` or `audiostart` | `listening` |
| `waking` or `listening` | Error `not-allowed` or `service-not-allowed` (permission denied) | `text`, with a notice under the composer: "Microphone is blocked. Allow it in your browser's site settings, or type here." The mic button stays, and tapping it shows the same help again. |
| `waking` or `listening` | Error `audio-capture` | `text`. Notice: "No microphone found. You can type instead." |
| `listening` | An interim result | Same state. Caption updates and the end timer restarts. |
| `listening` | A final transcript, or a tap on the genie (calls `stop()`, then waits for the final result) | If it is a plain yes and a bill is waiting: `holdingYes`. Otherwise: `thinking`, and `sendMessage({text})`. |
| `listening` | No speech within 8 s, or `end` with no words, or error `no-speech` | `minimised`. Notice: "I didn't catch that. Tap me to try again." |
| `listening` | Error `network`, `language-not-supported` or any other | `minimised`. Notice: "Voice isn't working right now. Tap me to try again, or tap here to type." |
| `listening` | Beside | `abort()`. The words heard so far go into the text box, unsent. Goes to `text`. |
| `holdingYes` | 3 s pass, or Send now | `thinking`, and the yes is sent |
| `holdingYes` | Cancel | `minimised`. Notice: "Not sent. Nothing was ordered." |
| `holdingYes` | Beside | `text`, with the yes in the text box, unsent |
| `thinking` | Stream finishes (`status` becomes ready) | `minimised`. Scroll to the start of Genie's reply, not the bottom. If the turn was spoken: read the reply aloud (`speaking`). |
| `thinking` | Stream fails (`status` is error, including 503, 429 or a network failure) | `minimised`. The notice shows the route's error text (for example "Genie's AI service is busy… try again in a minute"), with a Try again button that resends the same turn. The user's words stay in the chat. |
| `thinking` | Beside | `text`. The request keeps running and is not aborted (tools may already have changed the cart). Send stays disabled until the reply is done, as for a typed turn. |
| `thinking` | Tap on the genie | No change. Announces "Still thinking". |
| `minimised` | Tap on the genie | Cancel speech, then `waking` (in the same handler) |
| `minimised` | Beside, or a printable key on desktop while focus is not in a field | Cancel speech, then `text`. A typed key goes into the text box. Focus moves to the text box. |
| `minimised` | A tap on a control (Add to tray, the bill's Yes or No, Cancel order, a link) | The control does its normal job. If it sends a chat message, go to `thinking`. |
| any voice state | The page is hidden (tab switch or phone lock) | `abort()` and cancel speech. Goes to `minimised`, or to `text` if no reply came. |
| any | The browser has no SpeechRecognition (for example Firefox) | No mic button is drawn. The app is text only, with nothing broken. |

**Reduced motion.** There is no morph and no loops. Each state shows a still pose, and the change is instant or a 0–100ms fade. The words carry the state.

**Keyboard and screen reader.**
- The genie is a `<button>` whose `aria-label` follows the state: "Talk to Genie", "Genie is listening. Press to finish", "Genie is thinking", "Talk to Genie again".
- The band is a second `<button>`, "Type instead". Esc does the same thing.
- One `role="status"` line announces each change of state in words.
- The live caption is not announced word by word. Only the final heard text is announced ("Heard: …").
- Focus goes to the genie when voice starts and back to the text box when returning to text.
- The language toggle is disabled while listening.

## 3. Designer brief (frontend-designer, writes in `docs/design/` only)

### 3.1 The genie character
- **Concept to explore.** A wisp of lime that rises out of a small steel tiffin or handi when its lid lifts. The mic button becomes the lid. Its topknot is the forked-twig Y from the Twiggy mark, and it has a simple ink face.
- **Do not copy a film genie.** No blue skin, oil lamp, turban, vest, earring, goatee or beard. No sparkles, no glowing orb, no robot (direction.md 2.5).
- **Limits.** About 12 SVG shapes at most. Colours come from the existing tokens only (lime, ink, text, surface). It must read at 40px and at 200px. Lime is used as a surface, never as a thin stroke, as in the existing rule.
- **Poses** (a static frame of each; these are also the reduced-motion versions):
  1. Lid closed (the mic).
  2. Rising (the morph, in 2–3 frames).
  3. Listening: leaning in, hand to ear, slow pulse.
  4. Thinking: eyes up, a hand at the chin, three dots circling.
  5. Shrinking.
  6. Small idle.
  7. Small speaking: the mouth moves.
  8. Sorry: drooped, used with notices.
- **For each animation, give** the trigger, property, duration, easing and reduced-motion version (handbook section 2). Transform and opacity only. Each loop is under 2 s.
- **Sizes.** Expanded: 160px on phones, 200px on desktop. Small: 56px, with a touch target of at least 44px.

### 3.2 The dish tile without colour panels
- **Name-only variant, on `--surface`.**
  - Top row: the cuisine eyebrow in mono and `--muted`, with the price chip ("₹150 ALL-IN") on the right.
  - Then the dish name in condensed 800 type, 40–50px, in `--text`.
  - Then the existing body, unchanged: restaurant, diet mark with its word, spice bar with "Spice 3/5", time, allergens, "No peanut", and the Add to tray button.
  - Aim for about 120px less height than the current tile, to cut phone scrolling.
- **Photo variant.**
  - A 16:9 image above the name, with "Representative photo" and the credit in small text.
  - The alt text reads "Representative photo of pav bhaji".
  - The photo never signals diet.
- **Remove** the cuisine colour tokens from `system.md`. Update direction.md section 6 with a note pointing to this decision.

### 3.3 Screens to draw (each at 375px and at 1440px unless marked)
Use real dataset rows. The figures for S1 and S3 are already checked in direction.md section 3. Compute any new figure from the dataset the same way (direction.md section 9) and do not invent one.

| # | Screen | Content |
|---|---|---|
| F1 | Text mode, name-only tiles (375 and 1440) | The S1 result: Pav Bhaji, Chole Bhature (Regular) and Schezwan Fried Rice as name-only tiles, with the mic in the composer |
| F2 | Photo tile variant (1440 only, one tile) | The same Pav Bhaji tile with a photo slot and caption, to show the optional extra |
| F3 | Morph strip (375 only, 4 frames) | The mic becomes the lid, the lid lifts, the genie rises, the stage opens |
| F4 | S1 listening, Hinglish (en-IN) | Caption: "kuch spicy veg khana 300 ke andar peanut nahi". Status: "Listening · English" |
| F5 | S1 thinking | The stage shows the thinking pose. Above it, trace rows arrive: "Searched restaurants in Delhi · 21 dishes at 6 restaurants fit" |
| F6 | S1 minimised with output | Small genie in the band, the three picks above it (on the board at 1440), "Tap Genie to talk · Tap here to type" |
| F7 | S2 clarifying question, Hindi (hi-IN) | Spoken: "कुछ अच्छा सा भेज दो". Genie asks one question: "Kya mood hai: kuch spicy, kuch halka, ya meetha?" No tiles. Minimised. |
| F8 | S3 bill waiting for yes, then the yes hold | Bill for Pav Bhaji + Pani Puri (Special), ₹269. User says "haan". Strip: "Heard: 'haan'. Placing your ₹269 order in 3", with Cancel and Send now |
| F9 | S4 second confirmation above ₹2,000 (1440 only) | A large biryani order whose total is over ₹2,000, with the figure computed from the dataset. Genie: "That's ₹X, above your ₹2,000 limit. Say 'yes, X' to confirm." Show the caption heard as "yes X" |
| F10 | S5 no match | "veg Chinese without soy". Genie says first that no open Chinese restaurant has a soy-free veg dish. The trace shows the funnel. Up to 3 alternatives from other cuisines follow, as tiles |
| F11 | S6 tracking + talk again (375 only) | The tracker at PREPARING. The user taps the genie: "cancel kar do". Genie: it is already being prepared, so it can't be cancelled. The cancel window has passed. |
| F12 | S7 allergy refusal | Profile allergy dairy. "paneer tikka chahiye". The trace row reads "Blocked: contains dairy (your allergy)". Genie offers dairy-free picks |
| F13 | Notices (375 only, 4 small frames) | Mic blocked (text mode); "I didn't catch that"; "Voice isn't working right now"; AI service busy with Try again |
| F14 | Tap-away (375 only) | The listening state, then "Type instead" tapped, then text mode with the partial words in the box |
| F15 | Reduced-motion strip (375 only) | The still pose for each state, with its status words |

**Write-ups to add to `docs/design/`.**
- `specs/genie-voice.md`: the handbook's 8 sections for the stage, the band and the genie button.
- `specs/dish-tile.md`: both tile variants.
- The genie SVG at `docs/design/assets/genie.svg`, one `<g>` per pose with ids. The coder copies it into the component.

## 4. Developer brief (frontend-coder)

### 4.1 Components and files (all new unless marked)

| File | What it is | Unit-testable without a mic |
|---|---|---|
| `components/voice/genie-machine.ts` | A pure reducer: `(state, event) => {state, effects[]}`. States as in section 2. The events are: `micTap`, `genieTap`, `besideTap`, `recStart`, `interim`, `final`, `recEnd`, `recError(code)`, `silenceTimeout`, `holdElapsed`, `holdCancel`, `sendNow`, `chatStatus(status)`, `pageHidden`, `printableKey`. The effects are: `startRec`, `stopRec`, `abortRec`, `send(text)`, `speak(text)`, `cancelSpeech`, `fillComposer(text)`, `focus(target)`, `scrollToReply`. | Yes, all of it |
| `components/voice/voice-text.ts` | `previewPending(messages)`: the last preview_order output with a confirmation id that has no successful place_order after it. `needsYesHold(transcript, pending)`: uses `isAffirmative` and `amountsInYes` from `lib/genie`. `speakable(message)`: text parts only, no tool parts or markdown, with "₹269" read as "269 rupees". | Yes |
| `components/voice/speech.ts` | A thin browser adapter: `getRecognitionCtor()` (with the webkit prefix), `createRecognition(lang)` (`continuous=false`, `interimResults=true`), `speak(text, lang)` (prefers a hi-IN voice, else en-IN), `cancelSpeech()`. No logic. | No (manual) |
| `components/voice/useGenieVoice.ts` | Wires the adapter and the timers to the reducer and runs the effects. Takes `{status, sendMessage, regenerate, messages, setComposerText, lang}` from the chat screen. | Logic via the reducer; wiring manual |
| `components/voice/GenieStage.tsx`, `GenieCharacter.tsx`, `genie.module.css` | The band and stage, the genie and band buttons, the status line, the caption, the yes-hold strip and the notices. The character switches poses with `data-pose`. | No |
| `components/chat/Composer.tsx` (T15) | Gains a `mode: 'text' \| 'voice'` prop. In voice mode `GenieStage` replaces it. | — |
| `tests/unit/genie-machine.test.ts`, `tests/unit/voice-text.test.ts` | Tests | — |

`lib/genie/guards.ts` and `affirm.ts` stay unchanged. `guards.ts` is imported only if `amountsInYes` is moved to a client-safe file. If it is moved, that file belongs to the backend developer.

**Timers**, in the hook, which turns them into reducer events:
- No result 8 s after start: `silenceTimeout`, which calls `stop()`.
- 3 s (lead: was 1.5 s, see build-notes T18b) after the last interim result: `stop()`. This is needed because Safari does not always end by itself.
- A hard cap of 20 s.
- A 3 s yes hold.

### 4.2 How it plugs into the chat route
- No change to `app/api/chat/route.ts` or `lib/genie/*`.
- Voice calls the same `useChat` `sendMessage({text})` as the text box, so guards (a) to (d) and `isAffirmative` apply unchanged (`lib/genie/guards.ts:11-22`, `lib/genie/affirm.ts:50-61`).
- A spoken amount in words ("twenty one fifty") is not a plain yes, so the server refuses it. That is safe; the user can say it again or type it.
- Thinking ends on `status` ready and fails on `status` error. The error text is the route's `describeGenieError` text (`lib/genie/agent.ts:130-141`).
- The small "Spoken" mark on a user bubble is client-only. Use message metadata only if `safeValidateUIMessages` accepts it; otherwise keep a client-side set of ids.

### 4.3 Acceptance criteria
1. Reducer tests cover every row of the transition table in section 2, including tapping beside while thinking (no abort effect), tapping the genie while thinking (no effect), and a hidden page.
2. `needsYesHold` holds for "haan", "हाँ" and "yes please" when a preview is pending. It does not hold with no pending preview, nor for "haan but make it two" or "yes?".
3. `previewPending` is false after a successful place_order and true after a newer preview.
4. `speakable` drops tool parts and turns "₹269" into "269 rupees".
5. Unsupported browser (Firefox): no mic button is shown, and typing works.
6. Every state shows its status words. With reduced motion on, nothing loops.
7. Keyboard only: Tab to the mic, Enter (listening), Enter (sends), Esc (back to text with the words in the box). The screen reader announces each state.
8. Tapping Add to tray or the bill's Yes while the genie is small does that action and never switches to text.
9. The plan's T18 test still holds: a spoken "haan" after a preview places the order, through the hold. A spoken "haan" before any preview does not.
10. Device checklist (lead and owner, on real devices): Chrome on Android, Chrome on macOS, Safari on macOS, Safari on iOS.
    - The permission prompt appears from the tap.
    - Denying permission shows the blocked notice.
    - Recognition ends after silence, by itself or through the 3 s stop.
    - hi-IN returns Devanagari.
    - Genie's reply plays aloud, and on iOS it is unlocked by the mic tap.
    - Tapping the genie while it speaks cuts the speech, and the speech is not transcribed.
    - The page uses HTTPS (Vercel).

## 5. Changes to existing tasks in docs/plan.md

| Task | Change |
|---|---|
| T11 | Add `specs/genie-voice.md`, `specs/dish-tile.md`, `assets/genie.svg` and frames F1 to F15. Remove the cuisine tokens from `system.md`. Order: dish tile and genie concept first, on the morning of the 24th, for the owner to approve the genie's look on the 24th. Screens follow on the 24th and 25th. |
| T14 | `tokens.css` uses the Night Board dark tokens without cuisine colours. Otherwise unchanged. |
| T15 | Dish tiles are name-only (the photo slot sits behind a flag and stays off). The Composer gets the `mode` seam. The stage slot sits where the composer is. Note: T15's text still says polling, while L1 (SSE) overrides it. |
| T18 | Split in three. **T18a** (24th, can run alongside everything else, files in `components/voice/` and `tests/unit/` only): reducer, `voice-text.ts` and tests. It does not depend on design. **T18b** (morning of the 26th, after T15): adapter, hook, stage, character and hook-up. **T18c** (midday on the 26th): the device checklist, run by the lead and the owner. |
| T21 | Design QA adds all genie states, reduced motion, keyboard use, the tap-beside rule and both tile variants on a phone. |

**Cut line** (cut first at the top):
1. Photos. They are already off by default.
2. Speech output and the speaking pose. This is the plan's existing second cut, and the owner's flow works without it.
3. The morph animation. Replace it with a 150ms crossfade.
4. Looping animations. Use still poses with the status words.

**Minimum that still honours the owner:**
- The mic becomes a genie.
- Still poses for listening, thinking and small.
- A live caption.
- The genie shrinks on done.
- Tap the genie to talk again; tap the band to type.
- The yes hold, the notices and the status words.
- Name-only tiles with the diet and allergen marks intact.

Never cut: the yes hold, the words for each state, the diet and allergen marks, and the rule that taps on controls are never swallowed.

## 6. Open questions for the owner (each with a default)
1. **Photos.** May we download licensed photos (for example from Wikimedia Commons, with credit) for the 46 base dishes? Default: no. We ship name-only, and revisit after the freeze only if time is left.
2. **Reading replies aloud.** Should Genie speak its replies? Default: only for turns the user spoke, with a mute toggle in the band. Typed turns stay silent.
3. **Spoken yes hold.** Is a 3-second hold with Cancel and Send now acceptable before a spoken "yes" places an order? Default: yes, 3 seconds.
