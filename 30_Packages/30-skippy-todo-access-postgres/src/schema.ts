import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Every table TodoAccess owns is in this schema. Its tables refer to UserAccess's members (in
 * `user`), which migrates first; nothing in `user` refers back.
 */
export const todo = pgSchema("todo");

/** UserAccess's members, as far as the foreign keys here need them. */
const members = pgSchema("user").table("members", { id: bigint({ mode: "number" }).primaryKey() });

const audit = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: bigint("created_by", { mode: "number" }).references(() => members.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: bigint("updated_by", { mode: "number" }).references(() => members.id),
};

/** Lookup: own, assigned, open (up for grabs; claimed when it has a holder); seeded by a migration. */
export const holds = todo.table("holds", {
  id: smallint().primaryKey(),
  code: text().notNull().unique(),
});

/** Lookup: open, waiting, done, missed; seeded by a migration. */
export const todoStates = todo.table("todo_states", {
  id: smallint().primaryKey(),
  code: text().notNull().unique(),
});

/** Lookup: weekdays, weeks, monthly, yearly, after_done (FR-28); seeded by a migration. */
export const repeatKinds = todo.table("repeat_kinds", {
  id: smallint().primaryKey(),
  code: text().notNull().unique(),
});

/** Lookup: reward, payment, adjustment; seeded by a migration. */
export const entryKinds = todo.table("entry_kinds", {
  id: smallint().primaryKey(),
  code: text().notNull().unique(),
});

/** Shared and private lists. Deleting one removes its row; every version of its todos is then on no list. */
export const lists = todo.table("lists", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  private: boolean().notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  ...audit,
});

/** A repeating todo's rule. Its template is a `todos` row with no date of its own, never listed. */
export const repeats = todo.table("repeats", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  kindId: smallint("kind_id")
    .notNull()
    .references(() => repeatKinds.id),
  /** A bit per weekday, 1 for Sunday to 64 for Saturday, for weekdays. */
  weekdays: smallint(),
  /** Weeks, months, years or days between, by kind. */
  every: integer().notNull(),
  /** How many days ahead each one appears (FR-29). */
  leadDays: integer("lead_days").notNull(),
  /** The next occurrence's date; empty for after_done until the last is done. */
  nextOn: date("next_on", { mode: "string" }),
  /** Deleted from some occurrence on. */
  ended: boolean().notNull(),
  ...audit,
});

/** Each uploaded photo, once: its key in the bucket. Never deleted. */
export const photos = todo.table("photos", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  storageKey: text("storage_key").notNull().unique(),
  contentType: text("content_type").notNull(),
  ...audit,
});

/**
 * Every version of every todo, append-only, like kitchen.grocery_items: a todo is a chain of
 * versions, its root (version 1, whose id is the todo's id) and each one after it. The latest is
 * the one no version follows. A unique previous_id stops two changes from the same version both
 * landing (FR-8); a unique repeat and date makes each occurrence once.
 */
export const todos = todo.table(
  "todos",
  {
    // By default, not always: a root's id is reserved with nextval, then inserted.
    id: bigint({ mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),
    rootTodoId: bigint("root_todo_id", { mode: "number" })
      .notNull()
      .references((): AnyPgColumn => todos.id),
    version: integer().notNull(),
    previousId: bigint("previous_id", { mode: "number" })
      .unique()
      .references((): AnyPgColumn => todos.id),
    deleted: boolean().notNull(),
    title: text().notNull(),
    note: text(),
    listId: bigint("list_id", { mode: "number" }).references(() => lists.id, {
      onDelete: "set null",
    }),
    holdId: smallint("hold_id")
      .notNull()
      .references(() => holds.id),
    /** Whose todo it is: owner, assignee or claimer; empty while up for grabs. */
    holderId: bigint("holder_id", { mode: "number" }).references(() => members.id),
    /** The manager who assigned it (FR-9). */
    assignedBy: bigint("assigned_by", { mode: "number" }).references(() => members.id),
    dueOn: date("due_on", { mode: "string" }),
    /** At most one of due_on and expires_on. */
    expiresOn: date("expires_on", { mode: "string" }),
    rewardCents: integer("reward_cents"),
    stateId: smallint("state_id")
      .notNull()
      .references(() => todoStates.id),
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneBy: bigint("done_by", { mode: "number" }).references(() => members.id),
    sentBackReason: text("sent_back_reason"),
    repeatId: bigint("repeat_id", { mode: "number" }).references(() => repeats.id),
    /** An occurrence's date; empty on a template and on one-off todos. */
    occursOn: date("occurs_on", { mode: "string" }),
    ...audit,
  },
  (table) => [
    unique("todos_root_version").on(table.rootTodoId, table.version),
    unique("todos_id_root").on(table.id, table.rootTodoId),
    // A version can only follow a version of the same todo.
    foreignKey({
      name: "todos_previous_same_todo",
      columns: [table.previousId, table.rootTodoId],
      foreignColumns: [table.id, table.rootTodoId],
    }),
    index("todos_latest").on(table.rootTodoId, table.version.desc()),
    // Each occurrence once: its first version is the only one with version 1.
    uniqueIndex("todos_repeat_occurrence")
      .on(table.repeatId, table.occursOn)
      .where(sql`${table.version} = 1`),
  ],
);

/** A version's photos, in order. */
export const todoPhotos = todo.table(
  "todo_photos",
  {
    versionId: bigint("version_id", { mode: "number" })
      .notNull()
      .references(() => todos.id),
    position: integer().notNull(),
    photoId: bigint("photo_id", { mode: "number" })
      .notNull()
      .references(() => photos.id),
  },
  (table) => [primaryKey({ columns: [table.versionId, table.position] })],
);

/** Waiting suggestions only: accepting, dismissing or withdrawing deletes the row (FR-35). */
export const suggestions = todo.table("suggestions", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  /** Who it is for. */
  memberId: bigint("member_id", { mode: "number" })
    .notNull()
    .references(() => members.id),
  title: text().notNull(),
  note: text(),
  dueOn: date("due_on", { mode: "string" }),
  ...audit,
});

/** A suggestion's photos, in order. */
export const suggestionPhotos = todo.table(
  "suggestion_photos",
  {
    suggestionId: bigint("suggestion_id", { mode: "number" })
      .notNull()
      .references(() => suggestions.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    photoId: bigint("photo_id", { mode: "number" })
      .notNull()
      .references(() => photos.id),
  },
  (table) => [primaryKey({ columns: [table.suggestionId, table.position] })],
);

/** The balance ledger, append-only: never updated or deleted (FR-25). A balance is the sum. */
export const ledgerEntries = todo.table("ledger_entries", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  memberId: bigint("member_id", { mode: "number" })
    .notNull()
    .references(() => members.id),
  kindId: smallint("kind_id")
    .notNull()
    .references(() => entryKinds.id),
  /** Positive raises the balance, negative lowers it. */
  amountCents: integer("amount_cents").notNull(),
  /** The approved version, for a reward; unique, so each is credited once. */
  todoId: bigint("todo_id", { mode: "number" })
    .unique()
    .references(() => todos.id),
  note: text(),
  ...audit,
});
