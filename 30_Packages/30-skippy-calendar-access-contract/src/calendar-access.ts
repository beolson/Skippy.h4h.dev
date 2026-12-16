import { ResourceAccess } from "@h4hkit/service-ifx";
import { type DateTime, type Effect, type Option, Schema } from "effect";

/** One of an account's calendars at the provider, as discover last found it. */
export class CalendarRecord extends Schema.Class<CalendarRecord>("CalendarRecord")({
  id: Schema.Int,
  accountId: Schema.Int,
  providerCalendarId: Schema.String, // Google calendar id; CalDAV calendar URL
  name: Schema.String,
  color: Schema.optional(Schema.String),
  selected: Schema.Boolean,
  gone: Schema.Boolean,
}) {}

/** What a sync did: how many events the provider returned, and how many it added, changed or removed. */
export class SyncCounts extends Schema.Class<SyncCounts>("SyncCounts")({
  landed: Schema.Int,
  upserted: Schema.Int, // added or changed
  removed: Schema.Int,
}) {}

/** When and how much of an account to sync, and how its last syncs went. */
export class ScheduleRecord extends Schema.Class<ScheduleRecord>("ScheduleRecord")({
  intervalMinutes: Schema.Int,
  lookBackDays: Schema.Int,
  lookAheadDays: Schema.Int,
  nextSyncAt: Schema.DateTimeUtc,
  lastSyncedAt: Schema.optional(Schema.DateTimeUtc),
  lastSync: Schema.optional(SyncCounts), // the last sync that finished
  lastFailedAt: Schema.optional(Schema.DateTimeUtc), // only while the last sync failed
  lastFailure: Schema.optional(Schema.String),
}) {}

/** An account's calendars, and its schedule once it has been configured. */
export class AccountCalendarsRecord extends Schema.Class<AccountCalendarsRecord>(
  "AccountCalendarsRecord",
)({
  accountId: Schema.Int,
  calendars: Schema.Array(CalendarRecord),
  schedule: Schema.optional(ScheduleRecord),
}) {}

/** Which of an account's calendars to sync, and how. */
export class SetupRecord extends Schema.Class<SetupRecord>("SetupRecord")({
  calendarIds: Schema.Array(Schema.Int),
  intervalMinutes: Schema.Int,
  lookBackDays: Schema.Int,
  lookAheadDays: Schema.Int,
}) {}

/** An account whose sync is due. The provider comes from UserAccess's open, in the sync. */
export class DueRecord extends Schema.Class<DueRecord>("DueRecord")({
  accountId: Schema.Int,
  dueAt: Schema.DateTimeUtc,
}) {}

export class DiscoverRequest extends Schema.Class<DiscoverRequest>("DiscoverRequest")({
  accountId: Schema.Int,
  login: Schema.String,
  secret: Schema.Redacted(Schema.String),
}) {}

/** The window comes from the account's sync schedule, which CalendarAccessSchedule keeps. */
export class IngestRequest extends Schema.Class<IngestRequest>("IngestRequest")({
  syncId: Schema.String, // the sync's execution id, <accountId>/<dueAt>
  accountId: Schema.Int,
  memberId: Schema.Int,
  login: Schema.String, // Google email or Apple ID
  secret: Schema.Redacted(Schema.String),
}) {}

export class IngestResult extends Schema.Class<IngestResult>("IngestResult")({
  batchId: Schema.Int,
  landed: Schema.Int,
  full: Schema.Boolean,
}) {}

export class DigestResult extends Schema.Class<DigestResult>("DigestResult")({
  upserted: Schema.Int,
  removed: Schema.Int,
  skipped: Schema.Int,
}) {}

/** An event created here: the fields a member edits. */
export class LocalRecord extends Schema.Class<LocalRecord>("LocalRecord")({
  title: Schema.String,
  start: Schema.DateTimeUtc,
  end: Schema.DateTimeUtc,
  allDay: Schema.Boolean,
  location: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  members: Schema.Array(Schema.Int),
}) {}

export class RangeRecord extends Schema.Class<RangeRecord>("RangeRecord")({
  from: Schema.DateTimeUtc,
  to: Schema.DateTimeUtc,
}) {}

/** Which events to read: by ids, or in a range (an event overlapping it), narrowed by the rest. */
export class QueryRecord extends Schema.Class<QueryRecord>("QueryRecord")({
  ids: Schema.optional(Schema.Array(Schema.Int)),
  range: Schema.optional(RangeRecord),
  memberIds: Schema.optional(Schema.Array(Schema.Int)),
  providers: Schema.optional(Schema.Array(Schema.Literals(["local", "google", "apple"]))),
  deleted: Schema.optional(Schema.Boolean),
  history: Schema.optional(Schema.Boolean),
}) {}

/** One version of an event, compared with the one before it. */
export class VersionRecord extends Schema.Class<VersionRecord>("VersionRecord")({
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

/** An event: its latest version. */
export class EventRecord extends Schema.Class<EventRecord>("EventRecord")({
  id: Schema.Int, // the root version's id: the event's id
  version: Schema.Int,
  provider: Schema.Literals(["local", "google", "apple"]),
  accountId: Schema.optional(Schema.Int),
  title: Schema.String,
  start: Schema.DateTimeUtc,
  end: Schema.DateTimeUtc,
  allDay: Schema.Boolean,
  location: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  members: Schema.Array(Schema.Int),
  ownerId: Schema.Int,
  deleted: Schema.Boolean,
  createdAt: Schema.DateTimeUtc,
  createdBy: Schema.optional(Schema.Int),
  updatedAt: Schema.DateTimeUtc,
  updatedBy: Schema.optional(Schema.Int),
  history: Schema.optional(Schema.Array(VersionRecord)),
}) {}

export class CredentialsRevoked extends Schema.TaggedError<CredentialsRevoked>()(
  "CredentialsRevoked",
  {
    message: Schema.String,
  },
) {}

export class EventReadOnly extends Schema.TaggedError<EventReadOnly>()("EventReadOnly", {
  id: Schema.Int,
}) {}

/** The calendar could not be read or written, or the provider could not be reached. `cause` is for logs only. */
export class CalendarAccessError extends Schema.TaggedError<CalendarAccessError>()(
  "CalendarAccessError",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}

/**
 * The provider's side of the calendar, chosen per account by its provider (a strategy): listing an
 * account's calendars, fetching their raw changes into landing tables, and digesting a landed
 * batch, by the provider's format, into the shared calendar. Connecting is UserAccess's.
 */
export class CalendarAccessProvider extends ResourceAccess.Contract<
  CalendarAccessProvider,
  {
    discover(
      request: DiscoverRequest,
    ): Effect.Effect<ReadonlyArray<CalendarRecord>, CalendarAccessError | CredentialsRevoked>;
    /** Fails, landing nothing, if the account has no schedule, as when it was removed meanwhile. */
    ingest(
      request: IngestRequest,
    ): Effect.Effect<IngestResult, CalendarAccessError | CredentialsRevoked>;
    digest(batchId: number): Effect.Effect<DigestResult, CalendarAccessError>;
  }
>()("@h4hkit/skippy-calendar-access-contract/calendar-access/provider") {}

/**
 * Each account's calendars and sync schedule, the same for every provider: which calendars sync,
 * when each account is due, how its syncs went, and removing an account's or a member's calendar
 * data. It also migrates the module's tables.
 */
export class CalendarAccessSchedule extends ResourceAccess.Contract<
  CalendarAccessSchedule,
  {
    /** Migrates every table of the calendar module. */
    migrate(): Effect.Effect<void, CalendarAccessError>;
    calendars(
      accountIds: ReadonlyArray<number>,
    ): Effect.Effect<ReadonlyArray<AccountCalendarsRecord>, CalendarAccessError>;
    configure(
      actorId: number,
      accountId: number,
      setup: SetupRecord,
    ): Effect.Effect<AccountCalendarsRecord, CalendarAccessError>;
    /** Makes the account due now. Does nothing if it has no schedule. */
    requestSync(accountId: number): Effect.Effect<void, CalendarAccessError>;
    claimDue(
      now: DateTime.Utc,
      limit: number,
    ): Effect.Effect<ReadonlyArray<DueRecord>, CalendarAccessError>;
    /** A finished sync: when, and what it did. Clears the last failure. */
    recordSync(
      accountId: number,
      at: DateTime.Utc,
      counts: SyncCounts,
    ): Effect.Effect<void, CalendarAccessError>;
    /** A sync that failed: when, and why. The last finished sync's time and counts stay. */
    recordSyncFailure(
      accountId: number,
      at: DateTime.Utc,
      reason: string,
    ): Effect.Effect<void, CalendarAccessError>;
    /**
     * Everything an account brought in: its calendars, schedule, landed batches and events. Waits
     * for the step a running sync of the account is in.
     */
    removeAccount(accountId: number): Effect.Effect<void, CalendarAccessError>;
    /** A removed member's tags on the events they are assigned to. */
    removeMember(memberId: number): Effect.Effect<void, CalendarAccessError>;
  }
>()("@h4hkit/skippy-calendar-access-contract/calendar-access/schedule") {}

/**
 * The shared calendar's events, the same for every provider. Events are event-sourced: every
 * change appends a version. Only events made here can be changed; synced ones only reassigned.
 */
export class CalendarAccessEvents extends ResourceAccess.Contract<
  CalendarAccessEvents,
  {
    list(query: QueryRecord): Effect.Effect<ReadonlyArray<EventRecord>, CalendarAccessError>;
    create(actorId: number, event: LocalRecord): Effect.Effect<EventRecord, CalendarAccessError>;
    update(
      actorId: number,
      eventId: number,
      event: LocalRecord,
    ): Effect.Effect<Option.Option<EventRecord>, CalendarAccessError | EventReadOnly>;
    delete(
      actorId: number,
      eventId: number,
    ): Effect.Effect<boolean, CalendarAccessError | EventReadOnly>;
    restore(
      actorId: number,
      eventId: number,
    ): Effect.Effect<Option.Option<EventRecord>, CalendarAccessError>;
    assign(
      actorId: number,
      eventId: number,
      memberIds: ReadonlyArray<number>,
    ): Effect.Effect<Option.Option<EventRecord>, CalendarAccessError>;
  }
>()("@h4hkit/skippy-calendar-access-contract/calendar-access/events") {}
