# Feature process: Skippy's settings

We build features in seven steps, each run by a generic skill in `.claude/skills/`. The skills
describe the steps and work in any project; this page tells them how Skippy does things: where the
files go, which commands to run, and the standing decisions every design follows. Each skill reads
it at the start, and the **Project settings** below wherever it says "the project's …".

```text
1. Requirements ─▶ 2. UI design ─▶ 3. Design ─▶ 4. Refine ─▶ 5. Build ─▶ 6. Review ─▶ 7. Close out
   you decide,      screens and     Claude asks,  together     Claude      you test,    as-is doc
   Claude writes    prototypes      then drafts   with Claude  builds      until you    replaces the
   them down        (if it has UI)  the design                 to design   sign off     plan
        ✔ requirements ready  ✔ UI approved          ✔ design approved          ✔ signed off
```

| Skill                             | Steps                                | Start it when                          |
| --------------------------------- | ------------------------------------ | -------------------------------------- |
| `/feature-requirements <feature>` | 1: requirements, by interview        | you have an idea                       |
| `/feature-ui-design <feature>`    | 2: screens, prototypes, review       | the requirements are ready (if UI)     |
| `/feature-design <feature>`       | 3–4: technical design, refine        | the requirements (and UI) are approved |
| `/feature-build <feature>`        | 5–6: build, hand over, review        | the design is approved                 |
| `/feature-closeout <feature>`     | 7: as-is doc, delete the plan, merge | you've signed off                      |

`/clear` between skills: each starts from the files, never from the chat. You own the
requirements and every approval; Claude does the analysis, the design and the build.

## Project settings

| Setting                           | Skippy                                                                                                                                                                                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Feature folder (work in progress) | `10_Docs/designs/<feature>/`: `FunctionalRequirements.md`, `UIDesign.md`, `<feature>.design.json`                                                                                                                                                            |
| As-is docs                        | `10_Docs/features/<feature>.md`. Example: [features/calendar.md](features/calendar.md)                                                                                                                                                                       |
| Branches and PRs                  | `feature/<feature>` from an up-to-date `main`; one PR per feature. Rules in [CLAUDE.md](../CLAUDE.md)                                                                                                                                                        |
| Users and their words             | A household: members, managers, children. They use a **wall screen** (read at a distance, touched briefly) and **phones**                                                                                                                                    |
| Edge cases to always ask about    | Someone leaves the household; an outside service is down or revokes access; two people change the same thing; nothing to show yet; a child uses it; something deleted by mistake                                                                             |
| Architecture                      | [system-taxonomy.md](system-taxonomy.md) (layers, who may call whom, naming), [building-services.md](building-services.md), [persistence.md](persistence.md#table-conventions), and the [design checklist](#design-checklist) below                          |
| Technical design                  | A `<feature>.design.json` in the feature folder; format in [system-map.md](system-map.md#designing-changes). Check it with `just design <file>`; the user reviews it in `just map` under **Compare with**. "Nothing left to build" means the code matches it |
| UI stack                          | Tailwind and shadcn ([techstack.md](../techstack.md)); shared components in `40_Ifx/skippy-ui`                                                                                                                                                               |
| Prototypes                        | `20_Apps/skippy-web/src/prototypes/<feature>/`, routes in `src/routes/prototypes/<feature>/`, opened at `/prototypes/<feature>` in `just dev`. Screenshots with Playwright from `60_UAT`                                                                     |
| Verify                            | `just ci`; end to end `just uat`. `just uat` can't run beside `just dev`: ask the user to stop it first, never skip `just uat`                                                                                                                               |
| End-to-end tests                  | Playwright in `60_UAT/tests`. They never reach a real outside service                                                                                                                                                                                        |
| Logs while reviewing              | `aspire logs <app> --apphost 50_Infrastructure/apphost/apphost.mts`                                                                                                                                                                                          |
| Outside setup                     | A `just` script with `setup` and `teardown` (like `just entra`); manual steps in [SystemSetup.md](../SystemSetup.md)                                                                                                                                         |
| Database migrations               | `just db-generate <package> <name>`. After merging two branches that both add one, run `drizzle-kit check` in the package                                                                                                                                    |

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

**Database:** the [table conventions](persistence.md#table-conventions). In short:

- One Postgres schema per ResourceAccess, named after its prefix.
- Auto-numbered `bigint` identity keys, the four audit columns, and a foreign key on every column
  that refers to a row. `just check` enforces these.
- Lookup tables for shared value sets, link tables for many-to-many, versioned rows for history,
  no `household_id`, and no column without a purpose.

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
| `just uat` wasn't rerun before a push because it would have stopped your `just dev`.                                                                                                                     | Claude asks you to stop `just dev` for it, rather than skipping it.                                                                    |
| Open questions were buried in long reports ("say if you'd rather…").                                                                                                                                     | Every design round ends with a numbered **Open questions** list.                                                                       |
| The sign-in requirements were given only in chat.                                                                                                                                                        | Claude writes chat requirements to `FunctionalRequirements.md` and asks you to confirm them first.                                     |
