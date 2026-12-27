# Build notes

Written by the frontend-coder. How the frontend is built, and every choice made where
the design files were silent. The designer's files in `docs/design/` stay the truth for
intent; this file records implementation.

## T18a: genie voice logic (`components/voice/`)

Files: `components/voice/genie-machine.ts` (the reducer), `components/voice/voice-text.ts`
(`previewPending`, `needsYesHold`, `speakable`), tests in `tests/unit/genie-machine.test.ts`
and `tests/unit/voice-text.test.ts`. `amountsInYes` moved from `lib/genie/guards.ts` to
`lib/genie/affirm.ts` (which imports nothing) so the browser can use it without pulling the
server's place_order gate into the bundle; `guards.ts` re-exports it. `affirm.ts` is now
shared by browser and server and belongs to the backend developer (plan 4.1).

Decisions accepted by the lead (23 Dec):

1. **Page hidden while thinking:** the machine stays in `thinking` with read-aloud turned
   off for that reply. When the reply finishes it goes to `minimised` and shows it without
   speaking. Going to `minimised` at once would let the user open the mic and send while
   the first request still runs.
2. **Page hidden while waking, listening or holding a yes:** goes to `text`. Words heard,
   or the held yes, go into the text box unsent. Nothing is ever sent while the page is hidden.
3. **Additions to the plan's events and effects:**
   - `speechEnd` event, to leave the speaking sub-state.
   - `listenId` on every mic event, both timers and the `startRec` effect. It goes up by one
     each time the mic opens; an event from an older listen is ignored.
   - `bill` (from `previewPending(messages)`) on `final` and `recEnd`.
   - `replyText` (from `speakable(reply)`) on `chatStatus`, read only on `ready`.
   - Any chat request that starts in a voice state moves to `thinking` (the plan's
     minimised "a control sends a message" row, applied to every voice state). From
     `holdingYes` this drops the hold, so the bill's own Yes button and the hold can never
     both send a yes.
4. **The mic does not open while a reply is streaming** (`busy`). The designer needs to
   spec a disabled mic state for this.
5. *(Changed by the lead.)* `needsYesHold` holds a plain yes, or a yes whose amounts all
   equal the bill's total. A yes with another amount is sent as it is; the server refuses it.
   *(T18d: a plain yes only right after the bill or the second ask.)*
6. **`previewPending`:** a refused preview after a good one keeps the earlier bill pending
   (the server stores no confirmation for a refused preview). The 10-minute expiry is not
   checked: an expired bill is still held, and the server refuses it.
7. **Hindi replies:** `speakable` turns "₹269" into "269 rupees" in every language, as the
   plan says. "रुपये" may sound better with a hi-IN voice; for the designer or owner.
8. **What the T18b hook must do:**
   - Dispatch every change of the useChat status. A `ready` or `error` ends thinking only
     after `submitted` or `streaming` was seen.
   - Arm the 8 s silence timer on `recStart`, not on the tap, so the permission prompt
     does not count.
   - Tag mic events and timers with the `listenId` from `startRec`; clear timers when the
     state changes.
   - Announce "Still thinking" on a genie tap while thinking (the reducer returns no change).
   - Map notice codes (`micBlocked`, `noMic`, `notCaught`, `voiceFailed`, `notSent`,
     `replyFailed`) to the copy in plan section 2.
   - Decide what is a tap on empty space (G2: controls, scrolling, dragging and text
     selection are not). The reducer cannot test this.
   - No focus effect on `pageHidden`, so a phone keyboard does not pop up on return.
9. **Known gap:** if React never renders `submitted` (a failure before the fetch starts), a
   lone `error` is ignored and thinking stays until the user taps beside. Thought unlikely;
   the hook can use the promise from `sendMessage` as a backstop.

## Foundation for the web screens (before T14 and T15)

### Where things live

| What | Where |
|---|---|
| Tokens and base styles, dark only | `app/globals.css` (names and values from `docs/design/system.md` 1) |
| Fonts | `app/fonts.ts`, applied in `app/layout.tsx` as `--font-anek` and `--font-plex` |
| Session check for server pages | `app/session.ts`: `currentUserId()` reads the cookie and calls `verifyToken`, the same check as `lib/http/session.ts` |
| Return-after-login rule | `app/next-path.ts`: `safeNextPath()` allows only `/chat` and `/profile` |
| Pages | `/` redirects; `/login`, `/signup`, `/profile`, `/chat`; `/ui` (development only) |
| Screens to replace | `components/account/LoginScreen.tsx`, `SignupScreen.tsx`, `ProfileScreen.tsx` (T14, done); `components/chat/ChatScreen.tsx` (T15) |
| Shared components | `components/ui/`: `Button` (+ `buttonClass` for links), `TextField`, `Select`, `ChoiceGroup`, `Chip`, `Notice`, `Card`, `Logo`, `DietMark`, `AllergenWords`, `Field` (label, hint and error frame), `icons` |
| API client | `lib/client/fetch.ts` (`apiFetch`, `ApiError`), `lib/client/api.ts` (one function per route) |

T14 changes only `components/account/**`; T15 changes only `components/chat/**`. Neither needs to edit `app/`.

### Routes and redirects

- `/`: signed in → `/chat`; signed out → `/login`.
- `/chat` and `/profile`, signed out → `/login?next=/chat` or `/login?next=/profile` (specs/profile.md 3).
- `/login` and `/signup`, signed in → `/chat` (or the checked `next`). `LoginScreen` gets `next` as a prop, already checked. Any other value is dropped, so the login link cannot send a user to another site.
- A visit with no cookie never touches the database. A failure during the check (for example, the database is down) shows `app/error.tsx` with Try again.

### Choices where the design was silent or the files disagreed

1. **system.md arrived mid-task.** It is now the source, and the components follow it rather than the demo: help text goes under the field; pressing a button does not scale it; the diet and allergy questions are radio and checkbox chips (not the radio cards of direction C); there are three notice kinds; the diet colours are tokens.
2. **Not created as custom properties:** the type steps `--t-*` and the motion durations `--d-base` and `--d-move`. Their values in system.md are ranges (for example "64–72") or change with the context, so they cannot be single values. Each component takes its size from its spec instead. `--d-fast` (180ms) is created. *Question for the designer: do you want these as properties, and with which value each?*
3. **Font axes.** system.md asks for Anek with `wdth 75..100` and `wght 400..800`. next/font/google always requests an axis's full range (`node_modules/next/dist/compiled/@next/font/dist/google/get-font-axes.js`), so the files carry `wdth 75..125` and `wght 100..800`. It looks the same; the files are a little larger.
4. **₹ and Devanagari.** next/font writes every subset into the CSS with its unicode-range, and preloads only `latin` and `latin-ext`. ₹ (U+20B9) is in latin-ext, so it is preloaded. Devanagari loads when a page first shows it. Both were checked in the browser: ₹ measures the same whichever fallback follows Anek, and the Devanagari face is loaded.
5. **Focus ring** is `--focus` with offset 2px on `:focus-visible`. The demo's `border-radius: 6px` on the ring is left out, so a ring follows its element's own corners. A text field draws the ring on its whole box, and only while the input has focus; a Show button inside it draws its own.
6. **Busy buttons** (`busy`, `busyLabel`) keep focus: they use `aria-disabled` and ignore clicks instead of `disabled`, which would drop keyboard focus to the page. Both labels share one grid cell, so the width does not change. There is no dimming while busy: system.md's Loading row asks for none, though auth.md's word is "disabled".
7. **Hover** is only applied where the device has a pointer (`@media (hover: hover)`), so a tap on a phone does not leave a button looking hovered.
8. **Quiet button** is underlined on hover only (system.md 2.1). The account preview underlines it always; system.md wins.
9. **"(required)" and "optional".** `required` on a field adds "(required)" for screen readers and does not set the browser's own `required`, so a browser bubble never replaces our error words. A field without it shows "optional". A chip group never shows "optional" (as in the preview).
10. **Units inside a field** (₹, min) are hidden from screen readers, as in the preview. The label must name the unit, as in "Budget per order (₹)".
11. **Select chevron** is 16px (system.md), not the preview's 18px, and drawn as an element rather than a background image, so its colour is a token.
12. **Logo**: on phones the word is visually hidden, but screen readers still hear "Twiggy" (both previews hide the word at 900px).
13. **Not in the shared set:** the mic and send icon buttons (chat only), the textarea (profile only), the spice bar, the time and block marks (chat only), and the voice and reply-error notices. The screen that uses each one builds it.
14. **`/ui`** shows every shared component with real copy, and the ₹ and Devanagari samples. It returns 404 in production (checked in the build output).
15. **Smallest text.** The "ALL-IN" mono label on `/ui` is 11.5px, the system's minimum. The demo has 10.5px.

### Vertical centring

Anek draws its capitals about .17em above the middle of a line. Two fixes, never both on one element:

- **Button labels** are trimmed with `text-box` (T15, lead decision 8).
- **Everything else** uses `--cap-shift` (`app/globals.css`, system.md 1.2), T18d: words beside an icon move down by it, or the icon up; words alone in a box get twice that much padding above; a small chip takes it from the bottom padding and adds it at the top. Two places follow the same rule without being on the designer's list: the tick in a choice chip (`ui/ChoiceGroup.module.css` `.tick`), which sat 3px low once the words moved, and the account menu's items.

## T15: the chat screen

### Where things live

| What | Where |
|---|---|
| Chat messages → screen data (pure, tested) | `components/chat/read/`: `tools.ts` (tool calls, refusals), `picks.ts`, `applied.ts` (chips), `bill.ts`, `facts.ts`, `order.ts`, `tracker.ts`, `trace.ts`, `results.ts` (which reply shows what; conversation rows), `cart.ts`, `text.ts`, `problem.ts` (failures, and which button is safe), `new-chat.ts` (what New chat asks and gives back), `format.ts` |
| Tests | `tests/unit/chat-picks.test.ts`, `chat-bill.test.ts`, `chat-trace.test.ts`, `chat-tracker.test.ts`, `chat-step-clock.test.ts` (timings, transport, newest answer wins), `chat-imports.test.ts` (server code only as types), `chat-check.test.ts` (each state of `/ui/chat` shows what its title says, and its pretend server answers as the real one does), `chat-announcer.test.ts`; fixtures in `chat-fixtures.ts` are parsed through `lib/tools/schemas.ts`, so they have the real shapes |
| Screen and parts | `ChatScreen.tsx` (the network and state), `ChatView.tsx` (the screen, drawn from props only), `Header`, `Conversation`, `GenieReply` (+ greeting, user bubble), `Trace`, `Results` (picks, bill and tracker, used both inline and on the board), `Picks`, `DishTile`, `BillCard`, `Tracker`, `Tray` (board bar, phone bar, panel), `TrayItems` (steppers), `Dock`, `Composer`, `Board`, `AccountMenu` (the round button in the header) |
| Data hooks | `useCart` (newest answer wins, through `latest.ts`), `useBill` (the bill on screen), `useChatVoice` (the composer's text and the genie, T18c), `useOrderTracking` (events, then polling), `useRunningOrder`, `useSavedChat` + `saved-chat.ts`, `useOnline`, `useWaitingMessage` (the one message that waits for the connection), `useTimeAfter`, `useDelay` |
| Trace timings | `step-clock.ts`: the normal `/api/chat` transport with each stream chunk timed on its way through |
| Scrolling and focus | `useFollowReply.ts` (keeps a streaming reply's start moving to its place), `useKeepEndInView.ts` (the dock grew: keep the end of the chat above it), `useFocusAfterLoss.ts` (focus goes to the card's heading when the pressed control goes away or is disabled) |
| Status region | `announcer.tsx` |
| Every state in a browser | `/ui/chat` (`app/ui/chat`): the real `ChatView` with made-up messages and a pretend server. Development only, a 404 in production. No account and no model requests. "Check" at the top right chooses what the scripted microphone hears, makes the next reply fail, takes the browser offline, streams a long reply and starts the state again |
| Profile for the page | `app/chat/page.tsx` reads it on the server and passes name, city, address, diet, allergens and budget |

### Lead decisions, as built

1. The greeting is "Namaste {first name}. What would you like to eat?" (chat.md 5 has a Hinglish line; the lead chose English). With no name: "Namaste. What would you like to eat?"
2. Dish cards are name only. The photo variant is not built.
3. The bill's Yes always sends "yes, {total}" (T18d; ARCHITECTURE.md 7 says why). It never calls an order API. "No, change something" and "Get a new bill" ("Show me the bill") are chat messages too.
4. A `place_order` result with an `order_id` marks the bill placed and starts the tracker even if the reply then fails.
5. No server `next_step` and no refusal `message` is shown. Trace rows and the refused bill use words chosen by refusal code (`read/trace.ts` `REFUSED`). The only server text shown as is: a stream failure's words from `describeGenieError` (written for the user), the message limits' words (429 with `RATE_LIMITED`), and `/api/cart` refusals on a card or stepper (dish-tile.md 4 asks for "the API's error text").
6. The chat is kept in `sessionStorage` under `twiggy-chat`, with the user id; another user's chat is ignored. The account screens' log out (`components/account/logout.ts`) already removes every key starting with `twiggy-chat`; a test keeps the two names in step.
7. On load, the newest order from `/api/orders` is tracked if it is not delivered or cancelled. Its tracker sits under the greeting (phones) and on the board.
8. **Centring in controls.** `text-box: trim-both cap alphabetic` is on the text inside every `Button` (`components/ui/Button.tsx` now puts text in a span; icons stay beside it) and on the "on the board" link. Checked in Chrome 156 on `/ui`: in all ten buttons the capitals' centre is now 0.0px from the button's centre (before: about 3px high). Browsers without `text-box` keep the old look. Not applied to chips (their height comes from their text, so they would shrink) or to anything that clips with an ellipsis (descenders would be cut).

### How the bill, scrolling and focus work

1. **A cancelled bill stays out of date.** The server cancels a bill on any tray change, even one undone. `noteTrayChange` (`read/bill.ts`) remembers the id of the newest preview call when the tray changes, and the list is saved with the chat, so a reload keeps it. Three things add to it: a change made on this screen; a change by Genie (read from his `add_to_cart` results, not stored); and a loaded tray that differs from the bill, which means another tab or app changed it.
2. **When the tray is compared with the bill:** only when no turn is running, no tray request is out and the newest one worked (`useCart` `current`). An old tray must never cancel a good bill.
3. **A change made while Genie is answering** also marks the bill in that reply out of date, because the bill may have been made just before the change. At worst the user asks for one more bill.
4. **Only one bill exists on the screen:** `currentBill` returns the newest successful preview, so an earlier bill's card is not drawn at all. `canSayYes` names the only two states with a Yes button.
5. **A refused new bill** shows its reason in place of the button ("₹416 is over your ₹300 limit. Reduce the tray, or tell Genie a new limit."). Other refusals use the trace's words. Once the tray changes, "Get a new bill" returns.
6. **Following a reply:** each time the reply grows, its start moves up until it is 16px under the header, then stops for good. A wheel, a finger, a scroll key, Tab or a press on the chat ends it at once. New words move the chat instantly; only a jump of more than two lines (a card) glides. While a smooth scroll runs, Chrome ignores the wheel, and a glide for every few words would run all the time.
7. **Focus:** after Yes, "Get a new bill" or "Cancel order", focus goes to the card's heading. After a dish's last portion is removed, it goes to the tray's heading, or to the text box (in voice mode, the genie) if the tray is now empty.

### Choices where the spec was silent

1. **Picks:** up to three, in the search's order, one dish per restaurant before a second from any; dishes over the budget or time limit come last. The board headline is built from the request ("3 spicy veg picks for “pav bhaji” under ₹300"); a search that found nothing followed by one that did says "{n} picks that fit you instead".
2. **A card's add** sends the search's applied allergens and diet with it, so `/api/cart` checks the limits said in the chat as well as the profile's.
3. **Applied chips** have no tick (as in the demo). The tick stays on the card's "No peanut".
4. **Bill rows** show the diet in words in the fine line, with no mark (chat.md 4.2 lists words only). The out-of-date total's line-through is 0.05em thick (about 5px at 96px); the font's own line was too thin to see.
5. **A refused order** (a rule other than the second yes, an expired bill or a changed tray) shows a box notice with the refusal's words and "Get a new bill".
6. **Try again** resends the last message with no second bubble (`regenerate`). When it is not safe, the chat says what to do instead: T18d.
7. **A failed connection** says "Could not reach Twiggy. Check your connection." with Try again (chat.md 5 covers offline, not a failed request while online). "and try again" was dropped in T18d, because it stood above "Your order may have been placed. …".
8. **Trace timings** are measured in the browser from the stream; a chat restored after a reload shows no times. The summary reads "What Genie did · 4 steps · 1.2 s" (the total of the steps).
9. **Board link:** "Picks / Bill / Order on the board". On an older reply it brings that reply's results back to the board until a newer reply has results, then focuses its heading.
10. **Tray between 901 and 1240px:** system.md hides the tray's dishes there, which would leave no steppers. The "{restaurant} · n items" line is therefore a button that opens the tray panel (the phone's bottom sheet, at most 640px wide). It looks the same at rest. Approved by the designer.
11. **Tray panel backdrop** is `rgba(0, 0, 0, 0.6)`, the designer's answer. It is written in `Tray.module.css`; system.md has no token for it.
12. **Trash icon** for "−" at 1 is drawn in the system's icon style (it is not in system.md 3's list).
13. **Avatar** is 44px (the demo has 40px) for the 44px target minimum. The logo link's target is also 44px wide on phones, where only the 34px tile shows. The address pill links to `/profile`; the avatar opens the account menu (T18d). The pill shows the profile's address, or "{city} city centre", the same words the bill uses.
14. **Send** has `aria-disabled` while the box is empty or Genie is answering. With a mic, it is hidden while the box is empty, because the mic takes its place (as in the demo, at every width), except while it has the focus. With no mic it is always shown. Send, steppers and busy buttons use `aria-disabled`, so focus stays on the pressed control.
15. **Composer** is a textarea: one line at 52px, growing to 160px where `field-sizing` is supported. 2000 characters at most, the server's limit. Enter in an input method (Hindi typing) does not send.
16. **"In tray"** uses the secondary outline with the condensed 19px label, so it keeps the look of "Add to tray".
17. **Words about talking** (the bill's "type or say", the empty board's "Tap the lime mic") show only when the mic does. In a browser that cannot listen (Firefox): "You can also type “haan”." and "Type to Genie. …".
18. **Steppers** stop at 20 with "At most 20 of one dish per order." before asking the server.
19. **Keyframes** live in `components/chat/motion.module.css` and are composed into each part, because `app/globals.css` was out of scope.

### Checked, and not checked yet

- **Checked on `/ui/chat`** in the desktop app's browser: every state loads at 375, 768, 1024 and 1440px with no sideways scrolling and never more than one Yes. Following a long reply was measured frame by frame at 375, 1024 and 1440, and stopping it by wheel, PageUp and a press. The bill, tray, order and cancel flows were used by keyboard.
- **Not checked:** the signed-in `/chat` with the real server and real Genie turns (the wiring in `ChatScreen.tsx`), a screen reader, and a real phone. Stopping by finger was tested with a made-up touch event only. Check iOS Safari most of all: when a new bill replaces the old one, the old card above it goes away, and the page may jump there.

### Open questions

1. **Earlier bills disappear** when a newer one arrives; only the reply's words and trace stay. chat.md does not say what a replaced bill looks like. *For the designer.*
2. **Dragging the page's own scrollbar** in a narrow desktop window sends no event, so following does not notice it until the reply is in place.

## T14: sign-up, log-in and profile

### Where things live

| What | Where |
|---|---|
| Form rules (pure, tested) | `components/account/rules.ts` (limits, messages, allergy list, Vegan, number checks), `signup-form.ts` (`checkSignup`, `readSignup`), `login-form.ts`, `profile-form.ts` (`valuesFromProfile`, `checkProfile`, `profileChanges`), `failures.ts` (API error → what the screen says), `logout.ts` (`removeChatKeys`) |
| Tests | `tests/unit/account-forms.test.ts`. It also runs the server's own checks (`createWebUser`, `updateProfile` with a fake database) so the limits copied into `rules.ts` stay in step, and checks that account files import server code only as types |
| Screens | `LoginScreen`, `SignupScreen`, `ProfileScreen` (load, Try again), `ProfileForm` (save, discard, log out), `SaveBar`, `McpSection`, `CopyButton` |
| Parts | `AccountShell` (header, panel, column), `Question`, `FoodQuestions` (diet, allergies), `LimitFields`, `PasswordField`, `TextArea`, `ProblemBox`, `StatusRegion` (`useStatus`), `focus.ts` (`focusById`, `useFocusLater`), `GenieIdle` (the idle pose from `docs/design/assets/genie.svg`), `icons.tsx` (pin, copy, back) |

The placeholder screens are removed.

### Lead decisions, as built

1. Sign-up panel line 04: "Totals include 5% GST and ₹30 delivery. Above your budget, Genie asks you twice."
2. After sign-up: `/chat`. After log in: `next` (the page allows only `/chat` and `/profile`), otherwise `/chat`. Both use `router.replace`; the pages are dynamic, so the server's session check sees the new cookie. Log out uses a full page load, so nothing of the last user stays in memory.
3. No server `next_step` is shown. The words come from the specs, chosen by error code in `failures.ts`. If the server refuses one field, that field's own words from `rules.ts` go under it; the server's are shown only for the allergy list, which has no single message (`failures.ts` `fieldMessage`, T18d).
4. Log out removes every `sessionStorage` key that starts with `twiggy-chat`, and nothing else.

### Choices where the spec was silent or the files disagreed

1. **Focus after a failed sign-up submit** goes to the "Fix N things" box, as auth.md says; the box links to each field. The brief said "first wrong field"; that is where focus goes when there is no box (log in, profile, and a server refusing one field).
2. **Vegan** ticks Dairy and Egg in the allergy chips at once and says so through the status region. Picking another diet later leaves them ticked: an allergy is never removed without the user doing it.
3. **Typed allergy words** are split on commas, trimmed, and sent after the chips in `allergens`; the server keeps them as `other_allergens`. On the profile, saved words that are not chips are shown again in "Something else?".
4. **When errors show.** On leaving a field, only if it has text; an empty required field is reported on submit. An error clears as the field is fixed, and linked fields are checked together (No time limit with the time; diet and chips with the typed words).
5. **No `maxLength`**: a value that is too long gets an error instead of being cut short without notice. The limits are the server's, copied into `rules.ts` and tested against it.
6. **Numbers** accept "1,500" and spaces. Typing the saved number another way does not count as a change.
7. **Copy the specs did not give** (all in `rules.ts` `MESSAGES`): password over 200 characters, name, address, food notes or an allergy word too long, more than 30 allergies, and "Enter your password." on log in.
8. **Profile save failures.** Field errors go under the fields and the save bar says "Nothing was saved. Fix N things, then save again." Offline: "You’re offline. Nothing was saved." Logged out: "You’re logged out, so nothing was saved." with "Log in again". No answer in 20 s: "Twiggy didn’t answer, so your changes may not be saved. Save again to be sure." (the save may have reached the server). Anything else: "Something went wrong on our side. Nothing was saved. Try again shortly." Everything typed stays.
9. **Typing during a save** is kept; the bar stays for the newer change.
10. **Log out with unsaved changes** asks first with the browser's `confirm`. A failed log out says "Couldn’t log out. Check your connection and try again."
11. **Plain links** (`<a>`, not `next/link`) for the logo and "Back to chat", so the leave-page prompt runs. The lint rule is turned off on that one line in `AccountShell.tsx`, with the reason.
12. **"Back to chat" reads "Chat" at 420px and below** (the preview's word), so the address pill fits at 320px. The link's name stays "Back to chat".
13. **Save bar on narrow phones:** the words on one line, Discard and Save changes together under them.
14. **Address pill** shows the saved address (or the city), is cut with an ellipsis, and updates after a save.
15. **MCP token** lives only in React state: no URL, storage or log. It is cleared on `pagehide`, so going back to the page does not bring it back. The endpoint is built from `window.location.origin`. When the browser blocks copying, the text is selected and the spec's notice shows; it goes away once a copy works. On "Create a token" again, focus goes to Cancel.
16. **Loading:** the section headings with grey bars, and a grey bar for the eyebrow. Load failure: "Couldn’t load your profile. Try again." with a Try again button. A 401 goes to `/login?next=/profile`.
17. **Logged-out notice** comes from `/login?logged_out=1`.
18. **Wrong password:** the password is cleared and focused, the email kept, no field is marked (we do not know which is wrong), and the box says "Email or password is incorrect. Check both and try again."
19. **Email taken:** "An account with this email already exists." under Email, with "Log in instead". The password is kept.
20. **Before the script loads**, a submit posts to the page itself: the forms use `method="post"` and only the chips have `name`, so nothing (no password) can reach a URL.
21. **Icons** for pin, copy and back are in `components/account/icons.tsx` so as not to touch `components/ui/icons.tsx` while chat is being built. They can move there later.
22. **Profile budget help** is left out, as in the preview. Sign-up keeps it.
23. **Spacing:** a sign-up question's heading sits 16px above its answers (preview). A field focused after an error stops 48px below the header and clear of the save bar.

### Checked

- In headless Chrome against the dev server, with one test account: sign-up (empty submit, box links, blur errors, Vegan, No time limit, Show password, success to `/chat`, saved values read back), email taken, offline, log in (empty, wrong password, `next`), profile (loading, load failure and Try again, save, Saved for 3 s, discard, client error, offline, logged out, Vegan, typed allergies kept, token create, copy, copy blocked, Create another, token gone after leaving, leave-page prompt, log out clearing only `twiggy-chat` keys).
- Widths 320, 375, 768 and 1440 with no sideways scroll; touch taps at 375; keyboard Tab order, arrow keys in the diet chips, and Enter to submit.
- Not checked: a real screen reader, Safari, Firefox, or a real phone.

## T18b: the animated genie and the real microphone (`components/voice/`)

### Where things live

| What | Where |
|---|---|
| The rules (T18a, unchanged) | `genie-machine.ts`, `voice-text.ts` |
| Voice mode without React: state, effects, the yes hold, announcements | `voice-session.ts` (`VoiceSession`, `VoiceOptions`) |
| One listen: the recognizer's callbacks and timers → machine events | `listener.ts` |
| The browser's speech recognition and speech output | `speech.ts` |
| Every word shown or announced | `voice-copy.ts` |
| What counts as a tap on empty space, and what a key does | `beside-tap.ts` |
| Which pose, and where the morph starts | `poses.ts` |
| The hook that joins it to React, page taps, keys and focus | `useGenieVoice.ts` |
| What is drawn | `GenieStage.tsx`, `HoldStrip.tsx`, `GenieCharacter.tsx`, `MicButton.tsx`, `LangButton.tsx` |
| Small helpers | `media.ts`, `keyboard-inset.ts`, `useKeepFocus.ts`, `focus-at-end.ts`, `icons.tsx` |
| Check page, development only (404 in production) | `app/voice-check/`: a pretend chat, a scripted microphone, the real one, a log and every pose |
| Tests | `tests/unit/voice-listener.test.ts`, `voice-session.test.ts`, `voice-beside-tap.test.ts`, `voice-copy.test.ts`, `voice-parts.test.ts` (fakes in `voice-fakes.ts`) |

The press goes mic → `session.pressMic()` → machine → `recognizer.start()` in one call, with
nothing awaited. React draws afterwards. That is why the state lives in `VoiceSession` and
not in React state.

### Plugging it into the chat

Done in T18c (below): `components/chat/useChatVoice.ts` holds steps 1, 2 and 7.
`app/voice-check/PretendChat.tsx` is a smaller example of every step.

1. **Lift the composer's text** out of `Composer` into the screen (`text`, `setText`). The
   composer is not on the page in voice mode, and the words heard go into this text.
2. **Call the hook once** where `useChat` is:
   ```tsx
   const [lang, setLang] = useState<VoiceLang>("en-IN");
   const voice = useGenieVoice({
     status, messages, regenerate,
     sendMessage: ({ text }) => send(text, true), // the screen's own send, marked as spoken; a yes to the bill: onYes
     setComposerText: setText,
     focusComposer: () => focusAtEnd(fieldRef.current),
     lang,
     announce: (words) => announcer.say(words),
     errorText: problem?.text ?? null, // announced; beside the genie it says only "I couldn’t answer that."
     canRetry: problem?.button === "retry",
     yesCanPlace: bill !== null && yesCanPlace(bill), // false: the hold does not say "Placing your order"
     waiting: waiting !== null, // a message waits for the connection: no thinking, and the mic stays closed
   });
   ```
3. **Dock:** `mode={voice.dockMode}`, `voiceStage={<GenieStage voice={voice} />}`, and no tray
   bar while `voice.hideTray`. `GenieStage` must be a direct child of the dock.
4. **Composer:** `<LangButton voice={voice} lang={lang} onChange={setLang} />` before the text
   box and `<MicButton voice={voice} describedBy="chat-note" />` last. Show
   `voice.textNotice` (`kind`, `text`) as the note under the box; it replaces "Genie is still
   answering." when there is a mic. At 320px, hide Send while the box is empty, as the demo does.
5. **Bill:** put `{...BILL_TOTAL}` (from `HoldStrip.tsx`) on the total, so a phone keeps it
   12px above the dock during the yes hold.
6. **Dock CSS on phones:** `bottom: var(--keyboard-inset, 0px)` (the hook sets it) and
   `padding-bottom: max(var(--s3), env(safe-area-inset-bottom))`. The second needs
   `export const viewport = { viewportFit: "cover" }` in `app/chat/page.tsx`.
7. **Announcements:** one line per reply. The chat's "Genie replied." comes first and the voice's
   line, with what to do next, replaces it.
8. **Focus on the reply** after a spoken turn (chat.md 7) is moved by a script, so Safari will draw
   the focus ring around the reply after a tap; see `useTapped` in `useGenieVoice.ts`.
9. **Words about talking** show only while `voice.available`.

### What Safari on iPhone does

Read from WebKit's source and bug tracker on 24 Dec 2026. **Nothing here was tried on an iPhone.**

| Fact | Source | What we do |
|---|---|---|
| **iOS 27: only the first listen in a tab hears anything.** Later ones send `start` and `audiostart` and then nothing. A reload does not help; force-quitting Safari, or waiting about 1 to 2 minutes, does. Reported on 27.0 to 27.3 beta 1. | [Bug 321436](https://bugs.webkit.org/show_bug.cgi?id=321436) | Cannot be fixed from a web page. See the risk below |
| The cause was found and fixed in WebKit on 14 Dec 2026. The page does not say which iOS release will have it. | [WebKit PR 84786](https://github.com/WebKit/WebKit/pull/84786) | |
| Two reporters got repeated listens to work when a spoken phrase came before each listen and no listen was cut with `stop()` or `abort()`. | Bug 321436, comments 7 to 9 | After a final result we let the browser close the mic by itself. Genie's spoken reply comes between listens |
| After a final result, a non-continuous recognizer stops itself. | [WebSpeechRecognizerTask.mm](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/speech/cocoa/WebSpeechRecognizerTask.mm) | As above |
| Some versions never send a final result (18.7.9), or no `end` after `stop()`. | [hanlearn PR 667](https://github.com/georgeharvey3/hanlearn/pull/667), [expense-tracker PR 7](https://github.com/krishtafar123-cmyk/expense-tracker/pull/7) (developers' reports) | Stop 3 s after the last words (long enough for iOS 27 to end the listen first); end the listen ourselves 1.5 s after that, with the words heard |
| A new recognizer for each listen can bring the permission question back. | [voice-bookkeeping PR 3](https://github.com/jiaoyansonghk163/voice-bookkeeping/pull/3) (one report) | A recognizer that has ended is used again |
| Speech output is refused, with no error and no event, until `speak()` has once been called inside a tap. | [SpeechSynthesis.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/speech/SpeechSynthesis.cpp) | The first tap anywhere, also one on the mic, starts a silent, empty utterance. A refusal is noticed because nothing is speaking or waiting afterwards, so the genie never pretends to speak |
| `service-not-allowed` also means that the speech service is not available for the chosen language. | [SpeechRecognitionPermissionManager.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/SpeechRecognitionPermissionManager.cpp) | The machine shows "Microphone is blocked", which may be the wrong advice then |
| `start()` itself does not check for a tap in the current source. | [SpeechRecognition.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/speech/SpeechRecognition.cpp) | We still start inside the tap: it costs nothing, and the check may be elsewhere or in older versions |
| A tap on plain text may never reach `document` as a `click`. | [quirksmode](https://quirksmode.org/blog/archives/2014/02/mouse_event_bub.html) | Pointer events |
| The keyboard shrinks only the visual viewport, and Safari 26 can report a gap after it has closed. | [Chrome's viewport notes](https://developer.chrome.com/blog/viewport-resize-behavior), [Apple forum 800125](https://developer.apple.com/forums/thread/800125) | `--keyboard-inset`, only while a text field has focus |
| Focus moved by a script after a tap shows the focus ring. | [Bug 236782](https://bugs.webkit.org/show_bug.cgi?id=236782), [bug 278019](https://bugs.webkit.org/show_bug.cgi?id=278019) | The genie hides the ring after a tap, until a key is used |

**The demo risk.** On an iPhone with iOS 27, the second "tap Genie to talk" may hear nothing: after
8 s Genie says "I didn’t catch that. Tap me to try again." Before the demo: check the iOS
version and force-quit Safari. `LISTEN_MS.afterWords` in `listener.ts` is 3 s (the lead's
decision; it was 1.5 s), so that Safari ends the listen before we cut it. Do not lower it.

### Choices where the spec was silent or differs

1. **The mic tap also unlocks speech** when it is the first tap on the page (lead's decision in T18c,
   *to be confirmed on the phone*). Otherwise someone who only ever taps the mic would never hear a
   reply. The silent utterance is empty, starts before the mic (`touchend` comes before `click`), and
   is cancelled just before `recognizer.start()`, so speech and the microphone still do not overlap.
2. **The band has no `aria-label`.** Its name is its visible words ("Tap here to type" when small),
   because a name that differs from the words fails WCAG 2.5.3. The spec asks for "Type instead" always.
3. **Space** does not start typing while the genie is small. It scrolls the page or presses a button.
4. **More things that are not a tap:** a tap that only stops a flick (within 150 ms of a scroll,
   while the genie is small), and a click that clears a text selection.
5. **The caption** shows at most five lines; a longer sentence shows its end.
6. **Focus** goes to the genie when Cancel, Send now or Try again had it and disappears.
7. **The shrink and grow** start from a fixed offset in CSS instead of measured boxes. Only the
   morph from the mic is measured.
8. **`shrinking`** was a pose the approved demo never used. The designer dropped it (T18d).
9. **Reading voice:** a hi-IN voice if there is one, else en-IN, else the browser's own, for every reply (plan 4.1).

### Checked, and not checked

Checked in headless Chrome at 320, 375 and 1440px with the scripted microphone: every state, error
and tap rule, touch, mouse, keyboard only and reduced motion. The production build answers 404 for
`/voice-check`.

Not checked: Safari on any device, a real microphone, real speech output, and a screen reader. The
check page cannot be opened from a phone as it is: it is a 404 in production, and the dev server has
no HTTPS, which a microphone normally needs.

## T18c: the genie in the chat

The lime mic on `/chat` now turns into the genie. `/ui/chat` shows it in every state with a
scripted microphone (`?mic=scripted`, the default), the browser's own (`?mic=real`, drawn in the
same steps as on `/chat`) or none (`?mic=none`, what Firefox shows).

### How it is joined

1. **One hook, `useChatVoice`,** holds the composer's text, the language and the voice mode.
   `ChatScreen` and `/ui/chat` both use it, so the check page runs the real wiring.
2. **One bill, `useBill`.** The card and a spoken yes are judged by the same object.
3. **A spoken yes** to a bill with a Yes button does what the button does ("Placing order…" included).
   Any other words are an ordinary spoken message.
4. **One announcement per reply.** `Announcer` drops a line when another follows at once. The
   effect that says "Genie replied." stands above `useGenieVoice`, so the voice's line comes last.
5. **The bill's total** is marked for the yes hold only in the chat, not on the board. The board is
   hidden on phones, and `HoldStrip` looks for the last marked total on the page.
6. **When the dock grows** (the genie, a caption, a second line of text) and the end of the chat was in
   view, it stays in view, as in the demo. On phones the yes hold scrolls to the total instead.

### Lead decisions, as built

1. **The bill's two columns** depend on the width of the board (a container query), not of the window:
   from 540px of room, which is a window of about 985px. system.md and chat.md say one column below
   1240px; this replaces it. The total is 72px there, 96px from 700px of room, and 80px in one column.
   At 1024 × 768 the Yes of a two-dish bill ends 254px above the tray.
2. **"Twiggy Dot"** (`app/globals.css`): Anek draws "·" with no width, so that one character comes from
   a font the device has (Helvetica Neue, Arial, Roboto, Liberation or DejaVu). If a device has none
   of them, the dot looks as before.

### Fixed in `components/voice/`

1. **A yes to a bill that is out of date** said "Placing your ₹234 order in 3", though the server
   refuses it. With `yesCanPlace: false` it now says "Sending your yes for ₹234 in 3", the words
   the spec has for the first yes above the limit. The hold itself stays, because the server decides,
   and a yes that was misheard must never be sent at once. The line also changes if the tray is
   changed during the hold.
2. **"Type instead" broke into two lines** in the 380px chat column (901 to 1240px). Its icon is now
   hidden there too, as on the smallest phones.
3. **Speech unlock:** T18b, choice 1.

### Choices where the spec was silent

1. **A failed reply in voice mode** shows the reason in the chat and "I couldn’t answer that." beside the
   genie, with Try again only there (the designer's answer, T18d).
2. **The reply does not take focus** from the text box, if the user went back to typing before a
   spoken turn was answered.
3. **"Get the bill" in the phone's tray panel** while the genie is small: the tray bar makes way for the
   large genie, and the genie takes the focus.
4. **`viewport-fit=cover`** (for the home bar) also lets the page run under the notch when the phone is
   sideways, so the header, the columns and the tray panel add the safe-area insets.
5. **A restaurant name** that needs two lines on the bill is balanced ("Dragon / Kitchen 69").

### Checked, and not checked

- **All 31 states of `/ui/chat`** (as they were then) load at 320, 375, 768, 1024 and 1440px with no sideways scrolling, one mic and
  never more than one Yes.
- **Used on `/ui/chat`** at 320, 375, 768, 1024 and 1440px with the scripted microphone: picks, a waiting
  bill, one above the limit, the second yes, an out-of-date bill, a placed order, a failed reply with Try
  again, adding a dish and changing the tray while the genie is small, Cancel, Esc, leaving while Genie
  thinks, keyboard only, and one announcement per event. A spoken reply ends 16px under the
  header, or with the end of the chat in view if it is short.
- **The first tap** was checked with a stand-in recognizer: `speak("")`, `cancel()`, then `start()`, all in
  the same click.
- **Separators:** seen on `/ui/chat`. `/signup` has none. The one on `/profile` (name · email) is in Plex Mono,
  whose dot has its own width; that page was not opened.
- **Not checked:** the signed-in `/chat` in use (it was only seen to open at 375px, with the mic), Safari, a real phone, a real microphone, a screen reader.

### To check on the iPhone

1. The first tap of the visit is the mic: is the reply read aloud, and does the second listen hear anything?
2. After "Tap here to type", does the keyboard open? The text box takes focus 240 ms after the tap, when
   the genie has gone, and Safari may open the keyboard only for focus given in the tap itself.
3. The dock is clear of the home bar, and above the keyboard.
4. During the yes hold, the total is above the dock.

## T18d: fixes after the review and the design check

### One rule for a yes

The server takes a yes with the right amount at any time, and a bare yes only right after Genie showed
the bill or asked for its amount (`lib/genie/guards.ts`). The browser asks one pure function the same
question, `needsYesHold` (`voice-text.ts`), with `justAsked` saying whether the bill came just before.

- A spoken yes the server would not take is an ordinary message: no hold, and no "Placing order…".
- The hold says "Placing your ₹234 order" only if `yesCanPlace` (`read/bill.ts`) is true. Nothing else
  looks at the budget any more.
- After another answer from Genie, the bill's hint says "yes, 234" instead of "haan".
- `tests/integration/spoken-yes.test.ts` gives the same chats to the browser's rule and to the real server
  code. If one side changes alone, it fails.

### What a card may claim

- **Ticks on the bill:** a limit gets a tick only if every dish on the bill is known to meet it.
  `preview_order` does not say what is in a dish, so the facts come from the chat's search, menu and
  tray results (`read/facts.ts`). A dish the chat never described gives no tick for diet or allergens.
- **"Your order details changed, so this bill is out of date."** when the server says CART_CHANGED but the
  tray is as it was: the address changed.

### When something fails

| What failed | What the chat offers |
|---|---|
| A reply that changed nothing | Try again |
| A reply with any `place_order`, or a tray change or cancelling that worked or never answered | No button; one line says what to do ("Your order may have been placed. Ask Genie “Where is my order?” before you order again.") |
| 429 from Twiggy's own limits | The server's words. Try again, but not for the daily limit (a wait above 120 s) |
| 429 without them | The general words, and Try again |
| 400, which this screen can cause only with a chat that is too long | "This chat is too long for Genie to go on with. Start a new one: your tray stays as it is." and New chat |

### Offline

One message waits, with "Cancel", which puts its words back in the text box. Until it is sent or cancelled
nothing else can be sent, the typed text stays, and the mic stays closed. A spoken turn stops "thinking"
and the genie says that the message waits. When it is sent later, its reply is not read aloud.

### New chat, and logging out

- **The account menu** is new: the avatar was a plain link. It is the browser's own popover (Safari 17,
  Chrome 114, Firefox 125). While it is open, Esc and a tap outside only close it, also in voice mode.
  *No design exists for it: for the designer to look at.*
- **New chat** clears the chat, the error and the waiting message; it keeps the tray and a running order. It
  asks first (the browser's `confirm`) only if a bill that is not ordered, or a finished order, would go. Words
  that Genie never answered go back in the text box. It is off while Genie answers.
- **Logging out** tells the other tabs through a `BroadcastChannel`; each open chat clears itself and goes to
  the log-in page. A `/profile` open in another tab does not listen; its next request finds the session gone.

### From the designer's list

- **The page grew sideways** for about 200 ms at every mic tap on phones, and the dock dropped. The dock now
  clips sideways (`overflow-x: clip`). Measured in every frame at 375px: width 375 and the dock's end at 812;
  without the clip, 397 and 824.
- **An out-of-date bill** dims everything except its reason and "Get a new bill".
- **The first phone screen** says "Tap the lime mic and talk". An order found on load stands above it.
- **The dots on a dish card** have 4px between the parts, not 6px, so both dots look alike.

### Checked, and not checked

- **All 38 states of `/ui/chat`** load at 320, 375, 768, 1024 and 1440px with no sideways scrolling, one mic and
  never more than one Yes.
- **Used on `/ui/chat`** at 375px by keyboard: a second message while one waits, Cancel, the account menu (Enter,
  Tab, Esc, a tap outside, also in voice mode), New chat with a bill and with a running order. With the scripted
  mic: a turn while offline and its sending later, "haan" after another answer (no hold), "haan" after the second
  ask (placed), a failed reply. The new states were also seen at 1440px.
- **`/ui` and the sign-up page** at 375px, for the centring.
- **Not checked:** the signed-in `/chat` and `/profile` (the profile's new widths were only read, not seen), two
  real tabs, a real loss of connection, Safari, a real phone, a screen reader.

## T18e: after the iPhone test (27 December 2026)

- **The voice sounded robotic.** A Hindi voice read every reply, English ones too. `pickVoice` (`speech.ts`) now matches the reply's language, prefers natural voices and avoids Apple's novelty ones. Gemini's speech models were tried and rejected: about 18 s to make 5 s of speech on the free tier.
- **"teen sau" appeared as "teen jau".** `heard.ts` repairs it before the words are shown or sent. "jo" and "so" are real words, so they are repaired only before words such as "ke andar". The server also reads amounts in words now (`lib/domain/spoken-numbers.ts`): before, only the model understood "teen sau".
- **MCP:** published schemas name one type per field (the Inspector warned about `["number", "null"]`), and opening a database connection is tried twice, after a slow network failed a call.

### Second iPhone test: "teen sau" heard as "theme song"

- `heard.ts` also repairs English words that sound like a Hindi number, only right before "ke andar" or "rupaye".
- Mishearings cannot all be listed, so a limit with no readable number is now noticed in code (`hasUnclearAmount`) and Genie asks for the amount (`lib/genie/ask-amount.ts`). The next bare amount ("teen sau", "300") becomes the budget.
- The question does not come from the model. Told in the prompt to ask, it searched anyway; with its tools taken away, it once answered nothing.
