import { Job, Manager } from "@h4hkit/service-ifx";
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

/** The account isn't there, or isn't the member's. */
export class AccountNotFound extends Schema.TaggedError<AccountNotFound>()("AccountNotFound", {
  id: Schema.Int,
}) {}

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
 * For each of a member's connected accounts, which of its calendars to sync and how often, called
 * only from the web app. It never connects an account (AccountManager) and never syncs itself: it
 * makes the account due and queues `SyncCalendarsJob`, which runs CalendarManagerSync in the worker.
 */
export class CalendarManagerCalendars extends Manager.Contract<
  CalendarManagerCalendars,
  {
    /** Each of the member's accounts, with its calendars and sync settings. */
    list(memberId: number): Effect.Effect<ReadonlyArray<AccountCalendars>>;
    /** Asks the provider for the account's calendars. */
    discover(
      memberId: number,
      accountId: number,
    ): Effect.Effect<AccountCalendars, AccountNotFound | CalendarRejected>;
    /** Chooses the calendars to sync, and how; the first time, queues a sync at once. */
    configure(
      memberId: number,
      accountId: number,
      calendarIds: ReadonlyArray<number>,
      settings: SyncSettings,
    ): Effect.Effect<AccountCalendars, AccountNotFound | CalendarRejected>;
    /** Sync now: makes the account due, and queues a sync. */
    sync(
      memberId: number,
      accountId: number,
    ): Effect.Effect<AccountCalendars, AccountNotFound | CalendarRejected>;
  }
>()("@h4hkit/skippy-calendar-manager-contract/calendar-manager/calendars") {}

/**
 * The shared calendar's events, called only from the web app. Events made here can be changed;
 * those synced from Google or iCloud are read-only, apart from who they are assigned to.
 */
export class CalendarManagerEvents extends Manager.Contract<
  CalendarManagerEvents,
  {
    list(query: EventQuery): Effect.Effect<ReadonlyArray<CalendarEvent>>;
    create(actorId: number, draft: EventDraft): Effect.Effect<CalendarEvent, EventRejected>;
    update(
      actorId: number,
      eventId: number,
      draft: EventDraft,
    ): Effect.Effect<CalendarEvent, EventNotFound | EventRejected>;
    delete(
      actorId: number,
      eventId: number,
    ): Effect.Effect<CalendarEvent, EventNotFound | EventRejected>;
    restore(
      actorId: number,
      eventId: number,
    ): Effect.Effect<CalendarEvent, EventNotFound | EventRejected>;
    /** Who the event is for: any event, synced or not. */
    assign(
      actorId: number,
      eventId: number,
      memberIds: ReadonlyArray<number>,
    ): Effect.Effect<CalendarEvent, EventNotFound>;
  }
>()("@h4hkit/skippy-calendar-manager-contract/calendar-manager/events") {}

/** How many accounts were due, and so had a sync started. */
export class SyncStarted extends Schema.Class<SyncStarted>("SyncStarted")({
  started: Schema.Int,
}) {}

/** The due accounts couldn't be claimed. One account's failed sync is on its schedule instead. */
export class SyncFailed extends Schema.TaggedError<SyncFailed>()("SyncFailed", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

/**
 * Syncs whatever is due now, rather than at the worker's next tick. Queued by a manager service
 * that has just made an account due; the schedule says which accounts those are, so the job
 * carries nothing. Queued with id `<accountId>/<requestedAt>`.
 */
export const SyncCalendarsJob = Job.make("sync-calendars", { payload: {} });

/**
 * Syncing, in the worker only: on its timer, and for `SyncCalendarsJob`. `sync` claims the
 * accounts that are due and starts a durable workflow for each, which ingests the provider's raw
 * changes into landing tables, then digests them into the shared calendar.
 */
export class CalendarManagerSync extends Manager.Contract<
  CalendarManagerSync,
  {
    /** Starts a sync of every account that is due, without waiting for them. */
    sync(): Effect.Effect<SyncStarted, SyncFailed>;
  }
>()("@h4hkit/skippy-calendar-manager-contract/calendar-manager/sync") {}
