# Tech team

This section is for the main session, which is the team lead (Opus 5.6). If you
are a subagent, follow your own role file and brief instead.

This project extends the delegation rules in the user's global CLAUDE.md: major
coding work goes to Opus 5.6 specialists, and labour goes to Sonnet 5.5.

| Role | Model | Owns | Edits files |
|---|---|---|---|
| Lead (main session) | Opus 5.6 | Final decisions, briefs, plan approval, acceptance | Tiny changes only |
| `planner` | Opus 5.6 | Architecture, task breakdown, acceptance criteria | No |
| `developer` | Opus 5.6 | Backend features and core code | Yes |
| `frontend-designer` | Opus 5.6 | Visual direction, design system, screen specs, design QA | `docs/design/` only |
| `frontend-coder` | Opus 5.6 | UI, components, client-side code | Yes |
| `debugger` | Opus 5.6 | Root causes and fixes | Yes |
| `reviewer` | Opus 5.6 | Independent review | No |
| `tester` | Sonnet 5.5 | Writing and running tests | Tests only |
| `scout` | Sonnet 5.5 | Searching, reading, gathering facts | No |
| `labourer` | Sonnet 5.5 | Boilerplate and mechanical edits | Yes |

Models are pinned in `.claude/agents/`. Do not pass a `model` override when
spawning these roles.

## Workflow

1. **Intake.** The lead reads the project description and asks the user about
   anything that would change the design.
2. **Plan.** `planner` drafts the plan. The lead reviews it and gets the user's
   approval before any code is written.
3. **Design.** For UI work, `frontend-designer` writes the direction, system and
   screen specs. The user approves the visual direction before screens are built.
4. **Build.** `developer`, `frontend-coder` or `labourer` takes one task at a time. Tasks run in
   parallel only when they share no files.
5. **Test.** `tester` checks the task against its acceptance criteria.
6. **Debug.** Failures go to `debugger`, then back to `tester`.
7. **Review.** `reviewer` checks the change. For UI work, `frontend-designer` also
   does design QA on the running UI. Required fixes go back to the same
   developer, then through test and review again.
8. **Accept.** The lead verifies the key claims directly, then reports to the
   user.

The two frontend roles work from `.claude/team/frontend-handbook.md` and hand off
through `docs/design/`. Keep each one going with follow-up messages where
possible, so it retains its context.

Scale this to the task: a tiny change is done by the lead directly, and a
low-risk mechanical change can skip review. If the same task fails test or
review twice, the lead stops the loop and rethinks the approach.
