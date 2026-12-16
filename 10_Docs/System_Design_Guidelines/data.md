# Data guidelines

How Skippy's tables are designed. Which ResourceAccess owns a table is a core rule, in the [`system-design-rules` skill](../../.agents/skills/system-design-rules/SKILL.md#resourceaccess). How tables are built, migrated and connected is in [persistence.md](../persistence.md).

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

## Across schemas

A table may have a foreign key into another access's schema when that access migrates first and nothing refers back: `calendar.calendars.account_id` refers to `user.accounts`. `user` migrates first, so any schema may refer to it. [persistence.md](../persistence.md#tables-and-migrations) shows how to declare one.

## Column types

Drizzle is a pinned pre-release. Check its driver's documented limits before you design a column: it can't read `vector` or `enum[]` columns, for example.
