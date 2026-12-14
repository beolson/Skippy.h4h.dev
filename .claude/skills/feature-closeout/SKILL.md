---
name: feature-closeout
description: Close out a finished Skippy feature after the user signs off. Write its as-is doc in 10_Docs/features/, delete its requirements and design folder, update the docs that point at them, verify, and merge the PR when the user says to. Use when the user says a feature is done, or asks to close it out or replace its requirements with an as-is doc.
---

# Feature close-out: as-is doc → delete the plan → merge

You run phase 7 of [Feature-Dev-Process.md](../../../Feature-Dev-Process.md). Work on the feature's
branch, `feature/<feature>`, before it is merged, so `main` never holds a stale design. Only start
once the user has signed off on the feature in so many words.

## 1. Write the as-is doc

Write `10_Docs/features/<feature>.md` **from the code as built**, never from the plan. Use the
requirements and design only as a checklist of what to look for: where the code differs, the code
wins. Use these sections (see `10_Docs/features/calendar.md` for an example):

1. `# <Feature>` and a 2–3 sentence summary.
2. `## What <users> can do`: the behaviour users see, by page or flow, as built.
3. `## How it works`: the services (kind, package, what each does, its operations), the jobs and
   workflows (trigger and steps), the main flows.
4. `## Data`: the tables by schema, one line each.
5. `## Configuration and setup`: links to SystemSetup.md or the setup script, not copies.
6. `## Not supported`: what is out of scope, and what was deferred (from `## Decisions`).
7. `## Known gaps`: concrete limitations found in the code.
8. `## Why it works this way`: the few decisions from `## Decisions` that still explain the shape.
   Only claim a reason that is written down or that the user gave; never invent one.

Link with paths relative to `10_Docs/features/`. Check every claim against the code. If the doc is
long, a subagent can draft it from these instructions, but review its draft against the code before
you keep it.

## 2. Delete the plan

1. `git rm -r 10_Docs/designs/<feature>/`: the requirements, the UI design and the design. Also
   delete the feature's prototypes, `20_Apps/skippy-web/src/prototypes/<feature>/` and
   `src/routes/prototypes/<feature>/`, now that the real screens exist. Git history and the PR keep
   them.
2. Search for links to them, and to any older doc the new one replaces:
   `grep -rn "<feature>" --include=*.md --include=*.ts --include=*.tsx --include=*.mts --include=*.sh .`
   Point them at `10_Docs/features/<feature>.md`, including messages in code and scripts. Typical
   places: building-services.md, system-taxonomy.md, overview.md, getting-started.md, SystemSetup.md.

## 3. Verify and update the PR

1. Run `just ci` and `just uat`. Ask the user to stop `just dev` first if it is running.
2. Commit, push, and update the PR description: what the feature does, a link to the as-is doc, the
   requirements checklist, and anything left for the user to set up.

## 4. Merge

Merge only when the user says to. Then:

1. Switch to `main` and pull.
2. Delete the branch, locally and on GitHub.
3. If the merge brought in a Drizzle migration next to another new one, run
   `vp -C <package> exec drizzle-kit check` on `main`.
