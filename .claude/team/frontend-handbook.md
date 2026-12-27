# Frontend handbook

Shared by `frontend-designer` and `frontend-coder`. Both read this file and
everything in `docs/design/` before starting. Assume the other role has not seen
your work: anything it needs to know must be written in `docs/design/`.

## Shared files

| File | Written by | Contains |
|---|---|---|
| `docs/design/direction.md` | Designer | Audience, visual concept, principles, what to avoid |
| `docs/design/system.md` | Designer | Tokens, type, layout, motion, component rules |
| `docs/design/specs/<screen>.md` | Designer | One spec per screen or flow |
| `docs/design/build-notes.md` | Coder | Stack, where tokens and components live, conventions, constraints, deviations |

The designer owns intent and the coder owns implementation. Token names are
identical in `system.md` and in code. Only the designer adds or changes a token's
meaning or value. If the build needs a token that `system.md` lacks, the coder
stops and asks; the designer adds it before the coder uses it.

Files used by both frontend and backend (API types, API client, package
manifests, lockfiles, build and lint config) belong to one role per task, named
in the lead's brief. If the brief does not name an owner, ask before editing.

For UI tasks, the approved spec is part of the acceptance criteria. Where it
differs from the plan on states, copy or behaviour, the spec wins; the role that
notices the difference reports it to the lead.

## What a spec must contain

1. The user's goal on this screen, and the one thing they should notice first.
2. Layout at narrow, medium and wide widths, including what reflows or drops.
3. Components used, naming existing ones first and justifying new ones.
4. Every state that applies: default, hover, focus, active, disabled, loading,
   empty, error, success, and very long or missing content.
5. Real copy, including errors and empty states. No lorem ipsum.
6. Motion: trigger, property, duration, easing and reduced-motion version.
7. Accessibility: semantics, focus order, keyboard behaviour, announcements.
8. Intent: which details carry the design and must survive, and which are
   flexible if they prove costly to build.

## Quality bar

- WCAG 2.2 AA: contrast, visible focus, full keyboard use, target size, labels.
- Works from 320px wide upwards, at 200% zoom, with touch and with a mouse.
- Core Web Vitals in the "good" range: LCP 2.5s, INP 200ms, CLS 0.1 or better.
- Colour, spacing, type and motion values come from tokens, not one-off values.
- The result looks made for this product. A layout that would suit any other
  product after swapping the logo is not finished.

## Working together

- The coder raises anything ambiguous, costly or infeasible with the lead, with
  a proposed alternative that keeps the intent. The coder does not silently
  change the design.
- The designer answers by updating the spec, so the files stay the truth.
- After a build, the designer reviews the running UI against the spec. Findings
  say what is wrong, where, which spec line it breaks, and the exact correction.
- The coder records agreed deviations in `build-notes.md` with the reason.
