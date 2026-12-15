# Persistence

Data lives in PostgreSQL. Aspire runs it as the `postgres` container, with a persistent volume and one database, `db`.

## How apps connect

- Aspire passes the connection to each app that references `db` as `DB_URI`.
- `DatabaseUtility` (`30_Packages/40-skippy-database-utility-contract`) is the database, through Drizzle's native Effect driver (`drizzle-orm/effect-postgres`). Every ResourceAccess that keeps data in Postgres depends on it, never on the driver.
- `DatabaseUtilityPostgres` (`30_Packages/40-skippy-database-utility-postgres`) implements it. It opens the app's one connection pool from `DB_URI` (`PgClient` from `@effect/sql-pg`, the URL read as a redacted secret) and provides that pool as well, so `QueueUtilityPostgres` (job queues) and, in the worker, the workflow engine share it. An app provides `DatabaseUtilityPostgres` once, below everything that needs the database. Nothing in `40_Ifx` knows about Postgres.

Drizzle 1.0 is a pre-release, pinned exactly in the catalog. Check its driver's documented column-type limits before you design a table. For example, it can't read `vector` or `enum[]` columns.

## Tables and migrations

The shared calendar's tables are the first: `user.*` (members and linked accounts) and `calendar.*` (calendars, schedules, events and the sync's landing tables). A table lives in the ResourceAccess implementation package that owns it, in `src/schema.ts` (for example `30_Packages/30-skippy-order-access-postgres/src/schema.ts`). Its migrations are committed next to it, in `drizzle/`, and bundled into the package's code at build time, so whatever runs them needs no files on disk. [A ResourceAccess on Postgres](building-services.md#a-resourceaccess-on-postgres) has the files to copy.

Each ResourceAccess keeps its tables, and its migration journal, in a Postgres schema of its own, named after its prefix: `OrderAccess`'s tables are `order.*`. Nothing goes in `public`. `system-map check` (in `just check`) reports a table in the wrong schema, or in a package that implements no ResourceAccess.

A table may have a foreign key into another access's schema, when that access migrates first and nothing refers back: `calendar.calendars.account_id` refers to `user.accounts`. The package doesn't import the other access's tables (its package exports only its service). It declares a **reference table** instead: the other table's schema and name, with only its primary key.

```ts
// In 30-skippy-calendar-access-postgres/src/schema.ts: the user module's table, as far as the key needs it.
const accounts = pgSchema("user").table("accounts", {
  id: bigint({ mode: "number" }).primaryKey(),
});
```

Its drizzle-kit config is filtered to its own schema (`schemaFilter: ["calendar"]`), so drizzle-kit generates the foreign keys but never the reference tables. `system-map` doesn't count a reference table as the package's own, and draws its foreign keys to the real table. Start the migration that creates the schema with `CREATE SCHEMA IF NOT EXISTS`: Drizzle's migrator creates the schema of its journal first.

Migrations are applied through the layer taxonomy, as a step of system startup:

```text
skippy startup  (20_Apps/skippy-cli: a client)
  ├─ workflow engine tables        — app wiring: SqlMessageStorage and SqlRunnerStorage migrations
  └─ StartupManager.start()        — runs the startup steps in order
       ├─ UserAccessMembers.migrate() — user.*: members, accounts (first: calendar.* refers to them)
       ├─ CalendarAccessSchedule.migrate() — calendar.*, for the whole calendar-access module
       │    └─ DatabaseUtility     — Drizzle
       └─ QueueUtility.migrate()   — the job queue table
```

**All schema changes happen at startup.** The apps only read and write: `QueueUtilityPostgres` and the worker's workflow storage are built without their migrations (`PersistedQueue.layerStorageSql`, `SqlMessageStorage.layerStorage`, `SqlRunnerStorage.layerStorage`). That is what will let the apps run as a database role without DDL rights. The workflow engine is app wiring, not a service, so its migrations are wired in the CLI rather than run as a `StartupManager` step.

`StartupManager` owns everything that must happen before the apps start; migrations are its first steps, and other startup tasks can join them later. It is a plain manager, not a durable workflow: it runs before anything else, and the database it would keep workflow state in is the one being migrated. A ResourceAccess whose resource has storage exposes `migrate()`; the memory implementations make it a no-op. To add a resource, add a step calling its `migrate()` to `StartupManagerLive`, in the order it should run, and provide its implementation to `StartupManagerLive` in `20_Apps/skippy-cli/src/cli.ts`.

| Command                             | Does                                                                                                                               |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `just db-generate <package> <name>` | Writes a new migration from changes to a package's `schema.ts`, e.g. `just db-generate 30-skippy-order-access-postgres add-status` |
| `just startup`                      | Runs `skippy startup` (including migrations) against the database at `DB_URI`                                                      |

`just dev` and `just uat` run startup automatically: Aspire's `startup` resource runs `skippy startup`, and `web` and `worker` start only after it succeeds. A failed step exits non-zero, so the apps don't start.

Never change the schema without a migration.

## Table conventions

Every table follows these. `system-map check` (in `just check`) enforces the first three.

| Convention                                                                                                                                                                                                                                                                                                                                              | Rule                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| **Keys are auto-numbered.** A table's own key is `id`, `bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity()` (or `…ByDefault…` when the code must reserve an id first). Never text or a uuid: an id from outside, such as a provider's event id, goes in a column of its own.                                                           | `table-key`         |
| **Audit columns.** A table with an auto-numbered key has `created_at`, `created_by`, `updated_at` and `updated_by`; the `…_by` columns refer to `user.members` and are empty when the system, not a member, made the change. Copy the `audit` constant in `30-skippy-calendar-access-postgres/src/schema.ts`.                                           | `table-audit`       |
| **Foreign keys.** An integer column that refers to another row (`…_id`, `created_by`, `updated_by`) has a foreign key, across schemas too, through a reference table.                                                                                                                                                                                   | `table-foreign-key` |
| **Lookups.** A set of values other tables share, or one that carries data of its own (a name, an order), is a lookup table: a `smallint` key the migration seeds, a unique `code` and a `name`, like `user.providers`. A lookup numbers its own rows, and needs no audit columns. A column's own small set of states (`status`, `role`) is a text enum. |                     |
| **Link tables.** A many-to-many relationship is a table of its own, keyed by its two foreign keys and named for what it joins: `event_members`, not `event_tags`.                                                                                                                                                                                       |                     |
| **History is versioned rows.** A table whose history matters keeps every version as a row, each pointing to the one before (`previous_id`) and to the first (`root_event_id`), not a separate history table. See `calendar.calendar_events`.                                                                                                            |                     |
| **One household.** There is no `household_id`: every member is in the one household.                                                                                                                                                                                                                                                                    |                     |
| **Every column has a purpose** you can state. A column kept "in case" is left out.                                                                                                                                                                                                                                                                      |                     |

The rules skip a composite key (`primaryKey({ columns })`): that is a link table's, and its columns are checked as foreign keys.

## Tests

A ResourceAccess contract with several implementations can ship a conformance suite (`./testing`) that each implementation runs; it calls `migrate()` first. Tests that need Postgres read `DB_URI` and are skipped without it, as `database-utility-postgres` and `queue-utility-postgres` do. See [building-services.md](building-services.md#tests).
