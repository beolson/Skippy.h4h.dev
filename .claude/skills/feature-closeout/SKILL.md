---
name: feature-closeout
description: Close out a finished feature after the user signs off. Write its as-is doc from the code, delete its requirements, designs and prototypes, fix the links to them, verify, and merge the PR when the user says to. Use when the user says a feature is done, or asks to close it out or replace its requirements with an as-is doc. Step 7 of the feature process.
---

# Feature close-out: as-is doc → delete the plan → merge

Step 7 of the feature process: requirements → UI design → technical design → build and review →
close-out. The plan (requirements, designs and prototypes) gave way to code; one as-is doc now
describes the feature as it really is. Work on the feature branch before it is merged, so the main
branch never holds a stale design. Only start once the user has signed off in so many words.

## 0. Project settings

Read the project's feature-process doc: `10_Docs/feature-process.md`, or the one CLAUDE.md names.
From its **Project settings**, this skill uses the feature folder, where as-is docs go (and the
example to follow), where prototypes are, the verify and end-to-end commands, and how migrations
are checked.

## 1. Write the as-is doc

Write it where the project's settings say, **from the code as built**, never from the plan. Use the
requirements and designs only as a checklist of what to look for; where they differ, the code wins.
Follow the project's example as-is doc if there is one. Otherwise use these sections:

1. `# <Feature>` and a 2–3 sentence summary.
2. `## What <users> can do`: the behaviour users see, by screen or flow.
3. `## How it works`: the components and their operations, background work, the main flows.
4. `## Data`: what is stored, grouped as the project groups it.
5. `## Configuration and setup`: links to the setup steps or script, not copies of them.
6. `## Not supported`: out of scope, and deferred (from `## Decisions`).
7. `## Known gaps`: concrete limitations found in the code.
8. `## Why it works this way`: the few decisions that still explain the shape. Only give a reason
   that is written down or that the user gave; never invent one.

Check every claim against the code, and link with paths relative to the doc. If the doc is long, a
subagent can draft it from these instructions. Review its draft against the code before you keep
it.

## 2. Delete the plan

1. Delete the feature folder and the feature's prototypes. Git history and the PR keep them.
2. Search the repo for links to them, and to any older doc the new one replaces, in docs, code
   comments, messages and scripts. Point them at the as-is doc.

## 3. Verify and update the PR

1. Run the project's verify and end-to-end commands, asking the user to stop anything that would
   conflict.
2. Commit and push. Update the PR description: what the feature does, a link to the as-is doc, the
   requirements checklist, and anything left for the user to set up.

## 4. Merge

Merge only when the user says to. Then:

1. Switch to the main branch and pull.
2. Delete the feature branch, locally and on the remote.
3. If the merge brought in a database migration alongside another branch's, check them together
   the way the project's settings say.
