---
name: token-budget
description: Keep the remaining Twiggy work inside the weekly usage limit, finishing with about 10% left. Use before starting or resuming a subagent, before a full evaluation or browser test, when a turn starts after a long break, and when the user asks about usage, tokens or limits.
---

# Token budget

**Goal:** the project is ready to submit with about 10% of the weekly limit left. This is a
guide, not a hard stop. Never skip a safety check or a required test to save tokens.

## 1. Check

Call `mcp__ccd_session_mgmt__get_usage` (load it with ToolSearch if needed) at each step in
section 2, and before any subagent. It costs almost nothing. Read three numbers: the 5-hour
limit, the weekly limit, and this session's context size.

| Reading | Do |
|---|---|
| 5-hour above 80% | Start no new subagent. Do small work here, or wait for the reset. |
| 5-hour above 90% | Stop at a safe point: code compiles, notes written. Tell the user the reset time. |
| Weekly above 75% | Only the "must" rows in section 2. |
| Weekly above 90% | Stop, and tell the user what is left and what it would cost. |
| Context above 60% | Claude Code compacts by itself (set in `.claude/settings.local.json`). If it has not, ask the user to run `/compact`. |

## 2. What is left, in order

Percentages are of the weekly limit and are rough estimates. After each step, compare with
the real reading and correct the rest.

| Step | Who | Must | Estimate |
|---|---|---|---|
| Finish the screen fixes | the running frontend-coder | yes | 4% |
| Check them: tests, build, one order at phone and laptop size | lead | yes | 2% |
| Final evaluation: 25 requests, plus the late-allergy chat | script (Gemini, not Claude) | yes | 1% |
| Deploy, smoke test, live check | lead | yes | 1% |
| Fixes from the iPhone test | lead, or the same coder | yes | 4% |
| Code walkthrough with the owner, commits and pushes | lead | yes | 6% |
| README, ARCHITECTURE and eval log, final numbers | lead | yes | 1% |
| Second look at only the code changed after the review | reviewer | yes | 2% |
| More polish or bonus features | - | no | only if weekly is below 70% |

## 3. Where the tokens go

Measured on this project: subagents used almost 90% of the token cost. Most of the cost is an agent
reading its own long history again on every tool call, not the text it writes. So the number of
calls times the length of the history is what matters.

### Subagents
- Fix it here if it is one or two files and the cause is known. A subagent must first read the project.
- One long-lived agent gets expensive. Resume it for closely related work; for a new topic, or
  after about 150 tool calls, start a fresh one with a short brief.
- One agent at a time unless the work is urgent. Never two reviewers on the same code.
- The brief names the exact files and lines, the cause and the fix, so that nothing is searched for.
- Collect fixes into one list and send it once.
- Ask for short reports: status, changes as `path:line`, tests, open issues. At most 40 lines.
- Follow the models in CLAUDE.md. Mechanical edits, docs and test runs go to the Sonnet roles.

### Commands and files
- Print results, not logs: `npx vitest run 2>&1 | grep -E "Tests |FAIL"`.
- Read the lines needed (`sed -n`, `grep -n`), not whole files. Do not read a file again after editing it.
- Put independent checks in one call. Run the full suite once per finished change, not per edit.
- Read evaluation replies only for failures, "check by hand" rows and intents that changed.

### Browser
- Prefer `javascript_tool` or `find` with a small result over screenshots and full page reads.
- One batch per scenario. Screenshots at scale 0.4 or less, and only when the look matters.
- Use `/ui/chat` and `/voice-check` for states; keep the real chat for one full order.

### Conversation
- Short answers: what changed, what it means, what is needed next.
- Agent notifications that need no decision get one or two lines.
- After a break of more than an hour the whole history is read again at full price, so finish a
  step before pausing, and compact before a long pause.

## 4. Report

When the user asks, or when a table in section 1 says to act, give: weekly used, 5-hour used and
its reset time in the user's time zone, the steps left with their estimates, and the expected
amount left at the end. Say that the estimates are rough.
