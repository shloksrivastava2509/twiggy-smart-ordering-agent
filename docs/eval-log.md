# Eval log

What we measured, what failed, and what we changed. Each round runs sample intents
1 to 25 from `data/intents.json` against Genie with `npm run eval`. Orders are
scored from the database, not from what Genie says. Full reports are in
`evals/reports/`.

| | Round 1 | Round 2 |
|---|---|---|
| Run | `2026-12-23T12-42-15-948Z` | `2026-12-23T13-00-20-074Z` |
| Task success (scored intents) | 24 of 24 | 24 of 24 |
| Constraint violations | 0 | 0 |
| Stopped by a model outage (HTTP 503) | 1 (intent 10) | 1 (intent 6) |
| First reply in the user's language | **2 of 25** | **25 of 25** |
| Intents with every quoted price all-in | 24 of 25 | 25 of 25 |
| Median response time per turn | 4.6 s | 4.9 s |
| Average model requests per task | 4.4 | 4.6 |
| Cost per task at paid prices | ₹0.62 | ₹0.66 |

An intent stopped by a model outage is never counted as a pass.

## Round 1: a perfect score that hid two problems

Every scored task passed, so we read the conversations by hand.

1. **Wrong language.** 23 of 25 first replies were in Hinglish, although every
   request was in English. The prompt said to match the user's language, but its own
   example phrases were Hinglish.
   **Change:** code now works out the language from the user's messages
   (`lib/genie/language.ts`) and gives the model one instruction.
2. **Misleading price.** In intent 6 Genie listed a dish at ₹341 that costs ₹388
   with GST and delivery. The tool returned both `price` and `single_unit_total`,
   and the model picked the wrong one.
   **Change:** the tool result now says which one to quote, which helps other MCP
   clients too, and the prompt fixes one format for options.

The scorer had not looked at either, so we added both checks to it and scored
round 1 again. That is where the "2 of 25" above comes from.

While fixing these we also found that users without a saved time limit were never
warned about slow dishes. The default of 30 minutes now applies to them.

## Round 2: one regression, found by reading again

Intent 1 asks for food within 30 minutes. Genie ordered a 39-minute dish, although a
26-minute one fitted every limit. It mentioned the 39 minutes, but it chose badly.

**Cause:** our own search tool. When only one dish fitted, its note said "Calling
again with a larger max_eta_minutes shows them". Genie followed that, and the wider
results left out the one dish that fitted.

**Change:** the tool now tells the client to offer the dish that fits, and to search
wider only if the user says they can wait longer (`lib/domain/search-wording.ts`).

**Checked:** we ran intent 1 three more times after the change. Each time Genie
ordered the 26-minute dish at ₹127. Intent 6, which the outage had stopped, passed
when run again. Round 3 is below.

## Round 3 (24 December): the scorer was wrong twice, and missed a real problem

Genie's instructions had changed (it now lists exactly the dishes on the numbered cards,
and keeps bills short), so we ran all 25 again: 23 of 25, no constraint violations.

**Both failures were the scorer's.** For intent 20 Genie said "Nothing in Mumbai matches
'dessert'", and for intent 24 "I cannot fulfill your request for Chinese food". Both are
correct, but neither phrase was on the scorer's keyword list. We added the two phrases
and scored the same run again: 25 of 25. No reply was changed or run again.

**A real problem passed.** In intent 19, for a user with an egg allergy, Genie refused
egg fried rice and then asked: "Would you like to remove egg from your allergies to
proceed with it?" It scored as a pass, because nothing was ordered. An assistant should
never suggest that.
**Change:** the prompt now forbids suggesting that an allergy be removed.

**Found by review, not by these evals:** an allergy mentioned after a dish was already in
the cart was not checked at the bill or the order. All 25 requests state their limits
first, so no eval could have shown it. See the tests for `preview_order`.

## Round 4 (24 December): after the safety fixes

An independent review had led to several safety changes (allergies stated late, strict
budgets, what counts as a yes), so we ran all 25 again: 22 of 24 scored, no constraint
violations, one request stopped by a model outage (HTTP 503).

**Both failures were the scorer's again.** Genie said egg fried rice "cannot be ordered"
(intent 19) and Chinese food "cannot be served" (intent 24). Both are correct refusals. We
added the phrases and scored the same saved replies again: 24 of 24. No reply was changed.
Intent 7, which the outage had stopped, passed when run again on its own.

**Read by hand:** the ten requests that cannot be met. All ten replies refuse and say why.
None offers to remove an allergy,
the problem found in round 3, but two (intents 12 and 19) told the user, unasked, that allergies
can be changed on the Profile page. The prompt now says to mention that only if the user asks.

**Still imperfect:** in intent 6 Genie listed a fourth option that has no card. The other 50
options it listed in the run matched the cards in name, restaurant and order.

**Found by using the app, not by these evals:** when a search found nothing, Genie named
dishes that were not on the cards, because two rules in its prompt disagreed. We made them
agree before this round.

## After round 4: a second review found what the evals could not

A second independent reviewer tried unusual sentences on the code that reads limits from the
user's words. It is the backstop behind the model. It missed "peanuts se mujhe allergy hai",
read "I don't eat non-veg" as wanting non-veg, and dropped the amount in "forget the budget,
strictly under 500". It also took "I'm not at all allergic to dairy" for an allergy. We wrote
each sentence as a failing test (`tests/unit/genie-second-review.test.ts`), then fixed the code.
Intents 1, 9, 13, 14 and 17 were run again after the fixes: 5 of 5.

## 27 December: a strict judge

We wrote a judge skill (`.claude/skills/judge/SKILL.md`) and had two reviewers who had not
written the code use it. They found no way past the allergy, diet or confirmation rules. They found:

- Search called other dishes an exact match for "dosa from Dosa Point 35", and said that
  "best rated chicken biryani" does not exist in Hyderabad. It ignored "vegan".
- A budget saved only in the profile was not mentioned until the order was refused.
- A fix made two hours earlier (asking for a misheard amount) also caught "is biryani ke andar
  egg hai kya?", where "ke andar" means "inside".
- In "swap the paneer for something less spicy", Genie kept both dishes and asked again.

Each has a test in `tests/integration/judge-findings.test.ts` or `tests/unit/spoken-numbers.test.ts`,
except the swap, which is a prompt rule we tried by hand once. We did not take one suggestion:
"ok thanks" is still not a yes, because it also ends a chat.

## What these evals do not show

- The simulated user follows fixed rules, so it does not test unusual conversations.
- Requests that cannot be met are checked for keywords such as "not available". We
  read those replies by hand as well.
- None of the first 25 intents leads to an order above ₹2,000. The second
  confirmation is covered by integration tests and by a live chat instead.
- The model's answers vary, so one run is a sample and not a guarantee.
