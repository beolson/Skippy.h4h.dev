---
name: feature-build
description: Build a feature from its approved requirements, UI design and technical design, hand it over with a checklist against the numbered requirements, and fix what the user finds while testing until they sign off. Use when the user says to implement or build a designed feature, or reports problems while testing one. Steps 5–6 of the feature process.
---

# Feature build: implement → hand over → review until sign-off

Steps 5–6 of the feature process: requirements → UI design → technical design → build and review →
close-out. The feature folder is the whole handoff: the requirements with their decisions, the UI
design with its prototypes, and the technical design. If the user doesn't name the feature, ask.

## 0. Project settings

Read the project's feature-process doc: `10_Docs/feature-process.md`, or the one CLAUDE.md names.
From its **Project settings**, this skill uses the feature folder, the branch rules, the
architecture and build docs in `10_Docs/`, the verify and end-to-end commands, how to read logs,
how outside setup is done, and how migrations are made.

## 1. Prepare

1. Check out the feature branch.
2. Read everything in the feature folder, and the project's docs on building and on its
   architecture.
3. If the build needs a decision nobody has made, ask: at most 2 questions, each with a recommended
   option. Record the answers under `## Decisions`. A typical one: how to test against an outside
   service before the user's credentials exist.

## 2. Build

- Build until the code matches the technical design. Use the project's design check if it has one.
  If the code has to differ from the design, update the design and record why under
  `## Decisions`.
- **Screens:** build them from the approved prototypes and `UIDesign.md`, with the same layout,
  words and states, on real data. Reuse the prototype markup, but don't import from the prototypes.
- **Outside services:**
  - Test them against fakes. End-to-end tests must never reach a real one; refuse obvious test
    addresses in the code as a backstop.
  - Errors from a provider keep the provider's reason, so the log says what went wrong.
- **Setup outside the repo:**
  - Script it the way the project says, with setup and teardown.
  - A script assumes the user is already signed in to outside tools, checks they're signed in to
    the right place, and never signs in for them.
  - Secrets go straight into the project's secret store, never through a pipe or the terminal.
  - Document the steps that can only be done by hand, and try them yourself first where you can.
- **Tests:** unit tests for the logic, and end-to-end tests for the main flows.
- Commit in coherent steps, with tool or framework fixes in commits of their own.

## 3. Verify

Run the project's verify and end-to-end commands. If an end-to-end run would stop something the
user has running, ask them to stop it, run the tests, and tell them when to restart it. Never skip
the end-to-end tests instead.

## 4. Hand over

Report:

- **Results:** what passed: the verify and end-to-end commands, and the design check.
- **Requirements checklist:** every numbered requirement, marked **built**, **deferred** (naming
  the decision that deferred it) or **built differently** (and how).
- **What to set up:** anything left for the user, with links to the steps or the script.
- **How to try it:** what to open and what to do.

## 5. Review

The user tries the feature and reports what they see. For each report:

1. **Find the cause before fixing anything**, from the logs and the data. If the cause was hard to
   see, improve the error or the log line as part of the fix.
2. Fix it with a test for the exact case.
3. Tell the user how to see the fix: a restart, a step to repeat, and so on.
4. Keep the requirements checklist current. A change of scope goes under `## Decisions` first.

Push and open the PR when the user asks.

## 6. Sign-off

The feature is done only when the user says so in so many words. Then run
`/feature-closeout <feature>` on the same branch, before anything is merged.
