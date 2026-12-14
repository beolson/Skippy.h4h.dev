---
name: feature-build
description: Build an approved Skippy feature from 10_Docs/designs/<feature>/ (its FunctionalRequirements.md, decisions and *.design.json), then support the user's review until they sign off. Use when the user says to implement or build a designed feature, or reports problems while testing one.
---

# Feature build: implement → hand over → review until sign-off

You run phases 5–6 of [Feature-Dev-Process.md](../../../Feature-Dev-Process.md). Read it first. The
feature's folder, `10_Docs/designs/<feature>/`, is the whole handoff: the requirements, their
`## Decisions` section, `UIDesign.md` with its prototypes (for a feature with screens), and the
design. If the folder isn't named, ask which feature.

## 1. Prepare

1. Check out `feature/<feature>`, the branch the design was committed on.
2. Read `FunctionalRequirements.md` (decisions included), the design,
   [building-services.md](../../../10_Docs/building-services.md) and
   [system-taxonomy.md](../../../10_Docs/system-taxonomy.md).
3. If a decision is missing that the build needs, ask it: at most 2 questions, each with a
   recommended option. Add the answers to `## Decisions`. Typical: how to test a provider before
   the user's credentials exist.

## 2. Build

- Build in the order building-services.md gives, until
  `just design 10_Docs/designs/<feature>/<feature>.design.json` says **nothing left to build**. If the
  code has to differ from the design, update the design and record why in `## Decisions`.
- Follow the [table conventions](../../../10_Docs/persistence.md#table-conventions). `just check`
  enforces keys, audit columns and foreign keys.
- **Outside services:** test them against fakes. `just uat` must never call a real outside service
  (a tenant, Google, iCloud, mail); refuse obvious test addresses in the code as a backstop. Errors
  from a provider keep the provider's reason, so the log says what went wrong.
- **Setup the user does outside the repo:** write it as a `just` script with `setup` and `teardown`.
  It assumes the user is signed in (`az`, `gcloud` …), checks they're signed in to the right place,
  and never signs in for them. Secrets go straight into Aspire secrets, never through a pipe or the
  terminal. Steps that can only be done by hand go in [SystemSetup.md](../../../SystemSetup.md); try
  them yourself first where you can.
- **Screens:** build the real pages from the approved prototypes and `UIDesign.md`, with the same
  layout, words and states (empty, loading, failed, refused), on real data through server
  functions. Reuse the prototypes' markup; don't import from `src/prototypes`. Add `just uat`
  tests for the main flows.
- Commit in coherent steps. Map or framework fixes go in commits of their own.

## 3. Verify

Run `just ci` and `just uat`. The two can't run beside `just dev`. If `just dev` is running, ask the
user to stop it, run `just uat`, and tell them when to start `just dev` again. Never skip `just uat`
instead.

## 4. Hand over

Report:

- **Results:** `just ci`, `just uat` and `just design`.
- **Requirements checklist:** every requirement in `FunctionalRequirements.md`, by its number,
  marked **built**,
  **deferred** (naming the decision that deferred it) or **built differently** (and how).
- **What to set up:** anything left for the user, with links to SystemSetup.md or the script.
- **How to try it:** the pages to open and what to do on them.

## 5. Review

The user runs `just dev`, uses the feature and reports what they see. For each report:

1. **Find the cause before fixing anything**, from the logs (`aspire logs <app>`) and the data. If the
   cause is hard to see, improve the error or the log line as part of the fix.
2. Fix it with a test for the exact case.
3. Tell the user how to see the fix: restart `just dev`, force a full sync, and so on.
4. Keep the requirements checklist current. A change of scope goes into `## Decisions` first.

Push when the user asks, and open the PR into `main` if there isn't one.

## 6. Sign-off

The feature is done only when the user says so in so many words. Then run `/feature-closeout
<feature>`, on the same branch, before anything is merged.
