import {
  type AnyPgColumn,
  bigint,
  boolean,
  foreignKey,
  index,
  integer,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

/**
 * Every table CalendarAccess owns is in this schema. Its tables refer to UserAccess's members,
 * accounts and providers (in `user`), which migrates first; nothing in `user` refers back.
 */
export const calendar = pgSchema("calendar");

/**
 * UserAccess's tables, as far as the foreign keys here need them: only their ids. They belong to
 * the user-access package, which this one must not import; drizzle-kit, filtered to `calendar`,
 * generates the foreign keys to them and never the tables.
 */
const user = pgSchema("user");
const members = user.table("members", { id: bigint({ mode: "number" }).primaryKey() });
const accounts = user.table("accounts", { id: bigint({ mode: "number" }).primaryKey() });
const providers = user.table("providers", { id: smallint().primaryKey() });

const audit = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: bigint("created_by", { mode: "number" }).references(() => members.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: bigint("updated_by", { mode: "number" }).references(() => members.id),
};

/** An account's calendars at the provider, as discover last found them, and whether each is synced. */
export const calendars = calendar.table(
  "calendars",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    accountId: bigint("account_id", { mode: "number" })
      .notNull()
      .references(() => accounts.id),
    providerCalendarId: text("provider_calendar_id").notNull(),
    name: text().notNull(),
    color: text(),
    selected: boolean().notNull(),
    gone: boolean().notNull(),
    ...audit,
  },
  (table) => [unique("calendars_account_calendar").on(table.accountId, table.providerCalendarId)],
);

/** When and how much of each account to sync: one row per account, from its first configure. */
export const syncSchedules = calendar.table(
  "sync_schedules",
  {
    accountId: bigint("account_id", { mode: "number" })
      .primaryKey()
      .references(() => accounts.id),
    intervalMinutes: integer("interval_minutes").notNull().default(15),
    lookBackDays: integer("look_back_days").notNull().default(30),
    lookAheadDays: integer("look_ahead_days").notNull().default(183),
    nextSyncAt: timestamp("next_sync_at", { withTimezone: true }).notNull(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    // What the last finished sync did: events the provider returned, added or changed, removed.
    lastLanded: integer("last_landed"),
    lastUpserted: integer("last_upserted"),
    lastRemoved: integer("last_removed"),
    // Set while the last sync failed, and cleared by the next one that finishes.
    lastFailedAt: timestamp("last_failed_at", { withTimezone: true }),
    lastFailure: text("last_failure"),
    ...audit,
  },
  (table) => [index("sync_schedules_next_sync_at").on(table.nextSyncAt)],
);

/**
 * Every version of every event, append-only. An event is a chain of versions: its root (version
 * 1, whose id is the event's id) and each version after it, linked by previous_id.
 */
export const calendarEvents = calendar.table(
  "calendar_events",
  {
    // By default, not always: createEvent reserves a root's id with nextval, then inserts it.
    id: bigint({ mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),
    rootEventId: bigint("root_event_id", { mode: "number" })
      .notNull()
      .references((): AnyPgColumn => calendarEvents.id),
    version: integer().notNull(),
    previousId: bigint("previous_id", { mode: "number" })
      .unique()
      .references((): AnyPgColumn => calendarEvents.id),
    deleted: boolean().notNull(),
    providerId: smallint("provider_id")
      .notNull()
      .references(() => providers.id),
    accountId: bigint("account_id", { mode: "number" }).references(() => accounts.id),
    ownerId: bigint("owner_id", { mode: "number" })
      .notNull()
      .references(() => members.id),
    calendarId: bigint("calendar_id", { mode: "number" }).references(() => calendars.id),
    providerEventId: text("provider_event_id"),
    title: text().notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    allDay: boolean("all_day").notNull(),
    location: text(),
    notes: text(),
    ...audit,
  },
  (table) => [
    unique("calendar_events_root_version").on(table.rootEventId, table.version),
    unique("calendar_events_id_root").on(table.id, table.rootEventId),
    // A version can only follow a version of the same event.
    foreignKey({
      name: "calendar_events_previous_same_event",
      columns: [table.previousId, table.rootEventId],
      foreignColumns: [table.id, table.rootEventId],
    }),
    index("calendar_events_latest").on(table.rootEventId, table.version.desc()),
    index("calendar_events_synced").on(table.accountId, table.calendarId, table.providerEventId),
  ],
);

/** The members each version of an event is assigned to. */
export const eventMembers = calendar.table(
  "event_members",
  {
    versionId: bigint("version_id", { mode: "number" })
      .notNull()
      .references(() => calendarEvents.id),
    memberId: bigint("member_id", { mode: "number" })
      .notNull()
      .references(() => members.id),
    origin: text({ enum: ["owner", "assigned"] }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.versionId, table.memberId] })],
);

/** One ingest: a sync's raw fetch for one account, kept until 7 days after it is digested. */
export const landingBatches = calendar.table("landing_batches", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  syncId: text("sync_id").notNull().unique(),
  accountId: bigint("account_id", { mode: "number" })
    .notNull()
    .references(() => accounts.id),
  memberId: bigint("member_id", { mode: "number" })
    .notNull()
    .references(() => members.id),
  providerId: smallint("provider_id")
    .notNull()
    .references(() => providers.id),
  // Google email or Apple ID: digest finds the member's own attendance by it.
  login: text().notNull(),
  full: boolean().notNull(),
  windowFrom: timestamp("window_from", { withTimezone: true }).notNull(),
  windowTo: timestamp("window_to", { withTimezone: true }).notNull(),
  cursor: text(),
  status: text({ enum: ["ingested", "digested"] }).notNull(),
  ingestedAt: timestamp("ingested_at", { withTimezone: true }).notNull(),
  digestedAt: timestamp("digested_at", { withTimezone: true }),
  // A sync writes these rows, so created_by and updated_by stay empty.
  ...audit,
});

/** The raw changes in a batch, as the provider returned them. */
export const landingEvents = calendar.table(
  "landing_events",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    batchId: bigint("batch_id", { mode: "number" })
      .notNull()
      .references(() => landingBatches.id),
    calendarId: bigint("calendar_id", { mode: "number" })
      .notNull()
      .references(() => calendars.id),
    providerEventId: text("provider_event_id").notNull(),
    change: text({ enum: ["upserted", "removed"] }).notNull(),
    payload: text(),
    outcome: text({ enum: ["applied", "skipped"] }),
    reason: text(),
    ...audit,
  },
  (table) => [
    unique("landing_events_batch_event").on(table.batchId, table.calendarId, table.providerEventId),
  ],
);
