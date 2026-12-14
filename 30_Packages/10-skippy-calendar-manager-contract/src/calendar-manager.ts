import { AccountNotFound } from "@h4hkit/skippy-account-manager-contract";
import { Manager } from "@h4hkit/service-ifx";
import { type Effect, Schema } from "effect";

/** Where an event comes from: local for one created here. The codes of the `providers` lookup table. */
export const EventProvider = Schema.Literals(["local", "google", "apple"]);
export type EventProvider = typeof EventProvider.Type;

/** How often, and how much, of an account to sync. Defaults: 15 minutes, 30 days back, 183 days ahead. */
export class SyncSettings extends Schema.Class<SyncSettings>("SyncSettings")({
  intervalMinutes: Schema.Int.check(Schema.isBetween({ minimum: 5, maximum: 1440 })),
  lookBackDays: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 365 })),
  lookAheadDays: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 365 })),
}) {}

export class Calendar extends Schema.Class<Calendar>("Calendar")({
  id: Schema.Int,
  name: Schema.String,
  color: Schema.optional(Schema.String),
  selected: Schema.Boolean,
  gone: Schema.Boolean, // no longer at the provider
}) {}

/** What a sync did: the events it fetched from the provider (only the changes, except on a full pull), and how many it added or changed, or removed. */
export class SyncSummary extends Schema.Class<SyncSummary>("SyncSummary")({
  fetched: Schema.Int,
  addedOrChanged: Schema.Int,
  removed: Schema.Int,
}) {}

/** A connected account, as the calendar sees it. */
export class AccountCalendars extends Schema.Class<AccountCalendars>("AccountCalendars")({
  accountId: Schema.Int,
  provider: Schema.Literals(["google", "apple"]),
  label: Schema.String, // Google email or Apple ID
  calendars: Schema.Array(Calendar),
  settings: Schema.optional(SyncSettings), // none until first configured
  nextSyncAt: Schema.optional(Schema.DateTimeUtc),
  lastSyncedAt: Schema.optional(Schema.DateTimeUtc),
  lastSync: Schema.optional(SyncSummary), // what the last finished sync did
  syncFailedAt: Schema.optional(Schema.DateTimeUtc), // only while the last sync failed
  syncFailure: Schema.optional(Schema.String),
  lastError: Schema.optional(Schema.String), // the connection's: a revoked credential
}) {}

/** What manageCalendars is asked to do, for one of the member's connected accounts. */
export const CalendarCommand = Schema.Union([
  Schema.TaggedStruct("discover", { accountId: Schema.Int }),
  Schema.TaggedStruct("configure", {
    accountId: Schema.Int,
    calendarIds: Schema.Array(Schema.Int),
    settings: SyncSettings,
  }),
  Schema.TaggedStruct("sync", { accountId: Schema.Int }), // Sync now: queued
]);
export type CalendarCommand = typeof CalendarCommand.Type;

export class CalendarRejected extends Schema.TaggedError<CalendarRejected>()("CalendarRejected", {
  reason: Schema.Literals([
    "not-connected",
    "credentials-revoked",
    "unknown-calendar",
    "provider-unavailable",
  ]),
  message: Schema.String,
}) {}

export class DateRange extends Schema.Class<DateRange>("DateRange")({
  from: Schema.DateTimeUtc,
  to: Schema.DateTimeUtc,
}) {}

export class EventDraft extends Schema.Class<EventDraft>("EventDraft")({
  title: Schema.NonEmptyString,
  start: Schema.DateTimeUtc,
  end: Schema.DateTimeUtc,
  allDay: Schema.Boolean,
  location: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  members: Schema.Array(Schema.Int),
}) {}

/** What manageEvents is asked to do. */
export const EventCommand = Schema.Union([
  Schema.TaggedStruct("create", { draft: EventDraft }),
  Schema.TaggedStruct("update", { eventId: Schema.Int, draft: EventDraft }),
  Schema.TaggedStruct("delete", { eventId: Schema.Int }),
  Schema.TaggedStruct("restore", { eventId: Schema.Int }),
  Schema.TaggedStruct("assign", { eventId: Schema.Int, memberIds: Schema.Array(Schema.Int) }),
]);
export type EventCommand = typeof EventCommand.Type;

/** One or many events. A query with neither ids nor a range finds nothing, so none reads the whole calendar. */
export class EventQuery extends Schema.Class<EventQuery>("EventQuery")({
  ids: Schema.optional(Schema.Array(Schema.Int)), // one or many, by id
  range: Schema.optional(DateRange),
  memberIds: Schema.optional(Schema.Array(Schema.Int)), // assigned to any of them
  providers: Schema.optional(Schema.Array(EventProvider)),
  deleted: Schema.optional(Schema.Boolean), // include deleted events; default false
  history: Schema.optional(Schema.Boolean), // include each event's versions; default false
}) {}

export class HistoryEntry extends Schema.Class<HistoryEntry>("HistoryEntry")({
  version: Schema.Int,
  updatedAt: Schema.DateTimeUtc,
  updatedBy: Schema.optional(Schema.Int), // none for a sync
  changes: Schema.Array(
    Schema.Struct({
      field: Schema.String,
      before: Schema.optional(Schema.Unknown),
      after: Schema.optional(Schema.Unknown),
    }),
  ),
}) {}

export class CalendarEvent extends Schema.Class<CalendarEvent>("CalendarEvent")({
  id: Schema.Int, // the event, the same in every version
  version: Schema.Int,
  provider: EventProvider, // local: created here
  title: Schema.String,
  start: Schema.DateTimeUtc,
  end: Schema.DateTimeUtc,
  allDay: Schema.Boolean,
  location: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  members: Schema.Array(Schema.Int), // the members it is assigned to
  ownerId: Schema.Int,
  deleted: Schema.Boolean, // only in a query that asks for deleted events
  createdAt: Schema.DateTimeUtc,
  createdBy: Schema.optional(Schema.Int),
  updatedAt: Schema.DateTimeUtc,
  updatedBy: Schema.optional(Schema.Int), // none when a sync made the change
  history: Schema.optional(Schema.Array(HistoryEntry)), // when the query asks for it
}) {}

export class EventNotFound extends Schema.TaggedError<EventNotFound>()("EventNotFound", {
  id: Schema.Int,
}) {}

export class EventRejected extends Schema.TaggedError<EventRejected>()("EventRejected", {
  reason: Schema.Literals(["read-only", "invalid"]),
  message: Schema.String,
}) {}

/**
 * The shared calendar, called only from the web app: for each connected account, which of its
 * calendars to sync, and the events. It never connects an account (AccountManager) and never
 * syncs (IntegrationManager): Sync now queues IntegrationManager's `sync-account` job.
 */
export class CalendarManager extends Manager.Contract<
  CalendarManager,
  {
    manageCalendars(
      memberId: number,
      command: CalendarCommand,
    ): Effect.Effect<AccountCalendars, AccountNotFound | CalendarRejected>;
    queryCalendars(memberId: number): Effect.Effect<ReadonlyArray<AccountCalendars>>;
    manageEvents(
      actorId: number,
      command: EventCommand,
    ): Effect.Effect<CalendarEvent, EventNotFound | EventRejected>;
    queryEvents(query: EventQuery): Effect.Effect<ReadonlyArray<CalendarEvent>>;
  }
>()("@h4hkit/skippy-calendar-manager-contract/calendar-manager") {}
