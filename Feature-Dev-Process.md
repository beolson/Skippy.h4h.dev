# Feature development process

How we take a feature from requirements to merged code. You (the product owner) own the
requirements and every sign-off; Claude does the analysis, the design and the build. The process
comes from the shared household calendar, with the changes we learned from it built in
([what we changed and why](#lessons-from-the-calendar-feature)).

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
  FunctionalRequirements.md      what it must do (you write it; Claude records decisions in it)
  <feature>.design.json          the proposed services, contracts, calls and tables
```

`just map` finds designs in these feature folders (and still in `10_Docs/designs/` itself), and
`just design 10_Docs/designs/<feature>/<feature>.design.json` checks one.

When the feature is done, that folder goes away and one document replaces it:

```text
10_Docs/features/<feature>.md   how the feature works today (the as-is doc)
```

`<feature>` is a short kebab-case name, the same one used in the branch name.

## 1. Requirements

**You:** write `10_Docs/designs/<feature>/FunctionalRequirements.md`: the overview, what is in and
out of scope, the concepts, the behaviour and the rules. It describes what the feature does, not
which services do it.

**If you describe a feature in chat instead** (as we did for sign-in), Claude writes it down as
`FunctionalRequirements.md` first and asks you to confirm it before designing anything. Otherwise
the requirements only exist in a conversation that `/clear` will throw away.

**Claude:** creates the branch `feature/<feature>` from an up-to-date `main`. Design and build go on
this one branch and ship as one PR, so the branch is named for the feature, not for the design.

## 2. Design

Start with a prompt like:

> Review 10_Docs/designs/<feature>/FunctionalRequirements.md, ask me the technical questions, then
> write the design. Don't implement anything yet.

**Claude:**

1. **Reads** the requirements, the [service taxonomy](10_Docs/system-taxonomy.md), the
   [design checklist](#design-checklist) below and the current map.
2. **Asks** the technical questions that change the design, at most two per round, each with a
   recommended option. Typical ones: what is in v1 and what waits, where the identity comes from,
   how scheduled work runs, what external accounts or credentials are needed.
3. **Records the answers** in a `## Decisions` section at the end of `FunctionalRequirements.md`:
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
- adds every decision to `## Decisions` in `FunctionalRequirements.md`;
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
5. Runs `just ci` and `just uat`. If `just uat` would stop your running `just dev`, Claude asks
   before running it rather than skipping it.
6. Hands over with a **requirements checklist**: every requirement in `FunctionalRequirements.md`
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
- **One manager per area of the user's work**, each with few use cases: one `manage…` operation
  that takes a tagged command, and one `query…` operation that takes a query object.
- **Managers split by who drives them:** interactive setup (AccountManager) is not syncing
  (IntegrationManager, in the worker). A manager starts another manager's work only through a
  queued job.
- **Variations are strategies inside one service**: one contract, a base class with the shared
  work, and one implementation per provider in its own package. Strategies go at the
  ResourceAccess layer, not the manager layer.
- **A client or library used by one service is an internal module of that service**, not a
  Utility. It becomes a Utility when a second service needs it.
- **Data lands before it is digested**: an external sync copies the provider's raw data into landing
  tables (ingest), then applies the rules into the app's tables (digest).
- **External grants are tracked**: store which scopes a token was granted, so a new feature knows
  when to ask for more.

**Database**

- One Postgres schema per ResourceAccess, named after its prefix ([persistence.md](10_Docs/persistence.md)).
- Primary keys are auto-numbered (`bigint` identity), not text.
- Every table has the audit columns `created_at`, `created_by`, `updated_at`, `updated_by`.
- Every column that refers to another row is a foreign key, including across schemas.
- A fixed set of values is a lookup table with a foreign key, not free text.
- A many-to-many relationship gets its own table, named for the two things it joins
  (`event_members`, not `event_tags`).
- No column without a purpose you can state; if a column is only "in case", leave it out.
- One household: no `household_id` columns.
- History is kept by versioning rows (each version points to the one before, and to its root), not
  by a separate history table.

## Lessons from the calendar feature

What happened while we built the calendar, and what this process does about it.

| What happened                                                                                                                                                                                            | What we do now                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| The first design had about 20 services; it took a full round to cut it to 4. The second draft put the provider strategy on the manager.                                                                  | The [design checklist](#design-checklist) records these preferences, and Claude checks each draft against it.                          |
| The schema took five rounds of review (single household, many-to-many, lookup tables, auto-numbered keys, audit fields, versioning) for things that are really standing conventions.                     | The same: they are in the checklist's **Database** section.                                                                            |
| Decisions made in the design chat (v1 leaves out recurrence, privacy rules and merging; the member picker) weren't in any file. After `/clear`, you had to ask "is there anything else in this feature?" | Decisions go into `## Decisions` in the requirements as they are made, and the build ends with a requirements checklist.               |
| The design session ran out of context twice, mostly because of map and framework work done in the middle of it.                                                                                          | Files carry the state, not the chat. Tooling fixes get their own commits, and a big one is offered its own branch.                     |
| Map, framework and feature changes all landed in one PR of 131 files.                                                                                                                                    | Separate commits per concern, and the PR description has a section for each.                                                           |
| The branch was named `docs/calendar-design` but carried the whole build.                                                                                                                                 | One branch per feature, `feature/<feature>`, from the start.                                                                           |
| The design was saved in `10_Docs/designs/` instead of beside the requirements, because the map only looked there.                                                                                        | The map finds designs in feature folders.                                                                                              |
| Google failed with a 403 that the log reported as just "HTTP 403".                                                                                                                                       | Errors from external services keep the provider's reason. When a cause was hard to find, the fix includes a better log line.           |
| The setup steps in the sign-in doc were wrong (`aspire secret set` won't read a pipe), and the first manager email was never set.                                                                        | Setup is a `just` script with `setup` and `teardown` that checks what it depends on and fails loudly; Claude tries manual steps first. |
| `just uat` sent real Entra invitations to fake addresses.                                                                                                                                                | UAT never calls a real external service, and the code refuses test addresses.                                                          |
| `just uat` wasn't rerun before a push because it would have stopped your `just dev`.                                                                                                                     | Claude asks before running it, rather than skipping it.                                                                                |
| Open questions were buried in long reports ("say if you'd rather…").                                                                                                                                     | Every design round ends with a numbered **Open questions** list.                                                                       |
| The sign-in requirements were given only in chat.                                                                                                                                                        | Claude writes chat requirements to `FunctionalRequirements.md` and asks you to confirm them first.                                     |

## Still to do

- The calendar and sign-in features were built before this process. Their designs
  (`10_Docs/designs/calendar.design.json`, `10_Docs/designs/sign-in.design.json`) and the calendar's
  requirements still need closing out: as-is docs in `10_Docs/features/`, with `10_Docs/sign-in.md`
  moved there, and the designs deleted.
- The **Database** conventions above belong in [persistence.md](10_Docs/persistence.md) too, and
  could become `system-map check` rules (audit columns, identity keys, foreign keys on `*_id`).
- `just uat` could run beside `just dev` (its own ports and database), so it never has to be
  skipped.
