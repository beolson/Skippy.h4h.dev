# Persistence

Data lives in PostgreSQL. Aspire runs it as the `postgres` container, with a persistent volume and one database, `db`.

## How apps connect

- Aspire passes the connection to each app that references `db` as `DB_URI`.
- `DatabaseUtility` (`30_Packages/40-skippy-database-utility-contract`) is the database, through Drizzle's native Effect driver (`drizzle-orm/effect-postgres`). Every ResourceAccess that keeps data in Postgres depends on it, never on the driver.
- `DatabaseUtilityPostgres` (`30_Packages/40-skippy-database-utility-postgres`) implements it. It opens the app's one connection pool from `DB_URI` (`PgClient` from `@effect/sql-pg`, the URL read as a redacted secret) and provides that pool as well, so `QueueUtilityPostgres` (job queues) and, in the worker, the workflow engine share it. An app provides `DatabaseUtilityPostgres` once, below everything that needs the database. Nothing in `40_Ifx` knows about Postgres.

Drizzle 1.0 is a pre-release, pinned exactly in the catalog. Check its driver's documented column-type limits before you design a table. For example, it can't read `vector` or `enum[]` columns.

## Tables and migrations

A table lives in the ResourceAccess implementation package that owns it: `messages` is in `30_Packages/30-skippy-message-access-postgres/src/schema.ts`. Its migrations are committed next to it, in `drizzle/`, and bundled into the package's code at build time, so whatever runs them needs no files on disk.

Migrations are applied through the layer taxonomy, as a step of system startup:

```text
skippy startup  (20_Apps/skippy-cli: a client)
  ├─ workflow engine tables        — app wiring: SqlMessageStorage and SqlRunnerStorage migrations
  └─ StartupManager.start()        — runs the startup steps in order
       ├─ MessageAccess.migrate()  — applies this resource's migrations
       │    └─ DatabaseUtility     — Drizzle
       └─ QueueUtility.migrate()   — the job queue table
```

**All schema changes happen at startup.** The apps only read and write: `QueueUtilityPostgres` and the worker's workflow storage are built without their migrations (`PersistedQueue.layerStorageSql`, `SqlMessageStorage.layerStorage`, `SqlRunnerStorage.layerStorage`). That is what will let the apps run as a database role without DDL rights. The workflow engine is app wiring, not a service, so its migrations are wired in the CLI rather than run as a `StartupManager` step.

`StartupManager` owns everything that must happen before the apps start; migrations are its first steps, and other startup tasks can join them later. It is a plain manager, not a durable workflow: it runs before anything else, and the database it would keep workflow state in is the one being migrated. A ResourceAccess whose resource has storage exposes `migrate()`; the memory implementations make it a no-op. To add a resource, add a step calling its `migrate()` to `StartupManagerLive`, in the order it should run.

| Command                   | Does                                                                          |
| ------------------------- | ----------------------------------------------------------------------------- |
| `just db-generate <name>` | Writes a new migration from changes to `schema.ts`                            |
| `just startup`            | Runs `skippy startup` (including migrations) against the database at `DB_URI` |

`just dev` and `just uat` run startup automatically: Aspire's `startup` resource runs `skippy startup`, and `web` and `worker` start only after it succeeds. A failed step exits non-zero, so the apps don't start.

Never change the schema without a migration.

## Tests

`message-access-contract` ships a conformance suite (`./testing`) that both `message-access-memory` and `message-access-postgres` run. It calls `migrate()` first. The Postgres run needs `DB_URI` and is skipped without it.
