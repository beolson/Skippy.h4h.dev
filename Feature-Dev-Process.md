# Feature development process

How we take a feature from requirements to merged code. You (the product owner) own the
requirements and every sign-off; Claude does the analysis, the design and the build. The process
comes from the shared household calendar, with the changes we learned from it built in
([why](#why-the-process-looks-like-this)).

```text
1. Requirements ─▶ 2. Design ─▶ 3. Refine ─▶ 4. Build ─▶ 5. Review ─▶ 6. Close out
   you write        Claude asks,   together,     Claude      you test,    as-is doc replaces
   FunctionalReq.   then drafts    in just map   builds      until you    the requirements;
                    the design                   to design   sign off     design is deleted
        ✔ you approve the design ──┘                            ✔ you sign off ──┘
```

## Where the files live

While a feature is being built, everything about it sits in one folder:

```text
10_Docs/designs/<feature>/
  functional-requirements.md     what it must do (you write it; Claude records decisions in it)
  <feature>.design.json          the proposed services, contracts, calls and tables
```

A design proposes changes to the services, their contracts, the calls between them and the tables,
before any code is written; it doesn't cover how an operation does its work. Its format is in
[system-map.md](10_Docs/system-map.md#designing-changes). `just map` finds designs in these feature
folders, and `just design 10_Docs/designs/<feature>/<feature>.design.json` checks one: it lists what
is still to build, and fails on any problem.

When the feature is done, that folder goes away and one document replaces it:

```text
10_Docs/features/<feature>.md   how the feature works today (the as-is doc)
```

`<feature>` is a short kebab-case name, the same one used in the branch name.

## 1. Requirements

**You:** write `10_Docs/designs/<feature>/functional-requirements.md`: the overview, what is in and
out of scope, the concepts, the behaviour and the rules. It describes what the feature does, not
which services do it.

`/define-feature` interviews you and writes this file once you confirm it.

**If you describe a feature in chat instead** (as we did for sign-in), Claude writes it down as
`functional-requirements.md` first and asks you to confirm it before designing anything. Otherwise
the requirements only exist in a conversation that `/clear` will throw away.

**Claude:** creates the branch `feature/<feature>` from an up-to-date `main`. Design and build go on
this one branch and ship as one PR, so the branch is named for the feature, not for the design.

## 2. Design

Start with a prompt like:

> Review 10_Docs/designs/<feature>/functional-requirements.md, ask me the technical questions, then
> write the design. Don't implement anything yet.

**Claude:**

1. **Reads** the requirements, the [service taxonomy](10_Docs/system-taxonomy.md), the
   [design checklist](#design-checklist) below and the current map.
2. **Asks** the technical questions that change the design, at most two per round, each with a
   recommended option. Typical ones: what is in v1 and what waits, where the identity comes from,
   how scheduled work runs, what external accounts or credentials are needed.
3. **Records the answers** in a `## Decisions` section at the end of `functional-requirements.md`:
   one line each, with the date. Scope cuts go there too ("v1 leaves out recurrence rules, privacy
   rules and duplicate merging").
4. **Writes** `10_Docs/designs/<feature>/<feature>.design.json`, starting with the fewest services
   that do the job, and runs `just design` until it reports no problems.
5. **Reports** in a fixed shape:
   - a table of the services: kind, what each does, its operations;
   - the tables, by schema;
   - **What you need to provide:** accounts, app registrations, API keys, anything outside the repo
     (you can start on these while the design is reviewed);
   - **Open questions:** numbered, so you can answer "1: yes, 2: no".

## 3. Refine

**You:** open `just map`, pick the design under **Compare with**, and give feedback. The page
reloads within 2 seconds of each edit.

**Claude**, each round:

- edits the design and reruns `just design`;
- says what changed and why, and pushes back with reasons when it disagrees, rather than complying
  silently;
- answers "what is X / why is X" questions before changing anything, and changes it only once you
  say so;
- adds every decision to `## Decisions` in `functional-requirements.md`;
- ends with the numbered **Open questions**, or "none".

**When the map or the framework gets in the way** (the map can't show something, the framework
can't express a pattern), fix it on the same branch, but in its own commit with its own message,
so the PR stays readable. If the fix is big, Claude says so and offers a separate branch.

**You approve the design** in so many words ("the design is approved"). Claude then commits the
requirements, decisions and design together.

## 4. Build

Start a fresh session (`/clear`) with a prompt like:

> Implement 10_Docs/designs/<feature>/ as specified in its requirements and design.

The requirements, the decisions and the design are the whole handoff, which is why decisions are
written down during design and never left in the chat.

**Claude:**

1. Asks the remaining build questions (at most two), for example how to test against an external
   provider before your credentials exist.
2. Builds the services in the [building-services](10_Docs/building-services.md) order until
   `just design` says **nothing left to build**.
3. Tests external providers against fakes. **`just uat` never calls a real external service**
   (tenant, Google, iCloud, mail), and the code refuses obvious test addresses as a backstop.
4. Writes anything you must set up outside the repo as a script with `setup` and `teardown`, run
   through `just`. A script assumes you are already signed in (`az`, `gcloud` …): it checks that you
   are in the right place and stops if not; it never signs in for you. Secrets go straight into
   Aspire secrets, never through a pipe or the terminal. If a step can only be done by hand, it is
   documented in [SystemSetup.md](SystemSetup.md), and Claude tries it before handing it over.
5. Runs `just ci` and `just uat`. The two can't run at once: if `just dev` is running, Claude asks
   you to stop it, runs `just uat`, and tells you when to start `just dev` again. It never skips
   `just uat` instead.
6. Hands over with a **requirements checklist**: every requirement in `functional-requirements.md`
   marked **built**, **deferred** (with the decision that deferred it) or **built differently**
   (and how). This answers "is there anything else in this feature?" before you need to ask, and
   it becomes the outline of the as-is doc.

## 5. Review

**You:** run `just dev`, use the feature, and report what you see.

**Claude**, for each report:

- finds the cause before fixing anything, from the logs and the data (as with the iCloud spam
  invitations and Google's 403);
- fixes it with a test for the exact case;
- improves the error or the log line when the cause was hard to see, so next time the log says it;
- tells you how to see the fix (restart `just dev`, force a full sync, …);
- keeps the requirements checklist up to date.

Changes of scope found here ("I'll want bulk changes for testing") go into `## Decisions` first.

**You sign off** in so many words ("the feature is done").

## 6. Close out

On the same branch, before merging, Claude:

1. **Writes the as-is doc** `10_Docs/features/<feature>.md`, from the code as built: what the feature
   does, how it works (services, jobs, tables by schema, the main flows), its configuration and
   setup (linking to SystemSetup.md), what is deliberately not supported, and the known gaps. It
   describes the system as it is, never as it was planned, and keeps the decisions that still
   explain why it works the way it does.
2. **Deletes** `10_Docs/designs/<feature>/`: the requirements and the design. The git history keeps
   them, and the PR links to them.
3. **Updates** the docs that point at them (building-services.md, system-taxonomy.md, overview.md,
   SystemSetup.md).
4. Runs `just ci` and `just uat`, pushes, and updates the PR description: what the feature does,
   the as-is doc, the requirements checklist, and anything left for you to set up.

**You** say merge. Claude merges the PR, switches you to an up-to-date `main`, and deletes the
branch locally and on GitHub.

## Design checklist

Standing decisions, so they don't have to be made again in every review. Claude checks a draft
against them before showing it to you.

**Services**

- **Few, deep services.** Start from the fewest that do the job. Most of the logic lives in the
  ResourceAccess, not in more services.
- **One manager per area of the user's work**, a [module](10_Docs/system-taxonomy.md#managers) with
  one service per family of use cases and one method per use case. Never a method that takes a
  command union hiding several.
- **Managers split by area of the business; services within a manager split by who drives them:**
  syncing is CalendarManager's, in a service of its own because the worker runs it. A manager
  service starts another's work only through a queued job, even in the same module.
- **Variations are strategies inside one service**: one contract, a base class with the shared
  work, and one implementation per provider in its own package. Strategies go at the
  ResourceAccess layer, not the manager layer.
- **A client or library used by one service is an internal module of that service**, not a
  Utility. It becomes a Utility when a second service needs it.
- **Data lands before it is digested**: an external sync copies the provider's raw data into landing
  tables (ingest), then applies the rules into the app's tables (digest).
- **External grants are tracked**: store which scopes a token was granted, so a new feature knows
  when to ask for more.

**Database:** every [table convention](10_Docs/persistence.md#table-conventions) applies.

## Why the process looks like this

It comes from building the shared calendar. Most of its rules answer something that went wrong
there: a first design of about 20 services, five schema review rounds over what are really
standing conventions (now the checklist above), decisions lost to `/clear` (now `## Decisions` and
the requirements checklist), a 131-file PR mixing map, framework and feature work (now separate
commits), setup steps that were wrong (now `just` scripts Claude tries first), and `just uat`
sending real Entra invitations (now UAT never calls a real external service).
