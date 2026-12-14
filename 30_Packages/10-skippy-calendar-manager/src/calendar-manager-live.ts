import { AccountNotFound } from "@h4hkit/skippy-account-manager-contract";
import {
  type AccountCalendarsRecord,
  CalendarAccess,
  type EventRecord,
  LocalRecord,
  QueryRecord,
  RangeRecord,
  SetupRecord,
} from "@h4hkit/skippy-calendar-access-contract";
import {
  AccountCalendars,
  Calendar,
  type CalendarCommand,
  CalendarEvent,
  CalendarManager,
  CalendarRejected,
  type EventCommand,
  type EventDraft,
  EventNotFound,
  type EventQuery,
  EventRejected,
  HistoryEntry,
  SyncSettings,
  SyncSummary,
} from "@h4hkit/skippy-calendar-manager-contract";
import { SyncAccountJob } from "@h4hkit/skippy-integration-manager-contract";
import { Manager, Strategy } from "@h4hkit/service-ifx";
import { type AccountRecord, UserAccess } from "@h4hkit/skippy-user-access-contract";
import { DateTime, Effect, Option } from "effect";

const toCalendars = (account: AccountRecord, record: AccountCalendarsRecord | undefined) =>
  new AccountCalendars({
    accountId: account.id,
    provider: account.provider,
    label: account.label,
    calendars: (record?.calendars ?? []).map(
      (calendar) =>
        new Calendar({
          id: calendar.id,
          name: calendar.name,
          ...(calendar.color === undefined ? {} : { color: calendar.color }),
          selected: calendar.selected,
          gone: calendar.gone,
        }),
    ),
    ...(record?.schedule
      ? {
          settings: new SyncSettings({
            intervalMinutes: record.schedule.intervalMinutes,
            lookBackDays: record.schedule.lookBackDays,
            lookAheadDays: record.schedule.lookAheadDays,
          }),
          nextSyncAt: record.schedule.nextSyncAt,
          ...(record.schedule.lastSyncedAt ? { lastSyncedAt: record.schedule.lastSyncedAt } : {}),
          ...(record.schedule.lastSync
            ? {
                lastSync: new SyncSummary({
                  fetched: record.schedule.lastSync.landed,
                  addedOrChanged: record.schedule.lastSync.upserted,
                  removed: record.schedule.lastSync.removed,
                }),
              }
            : {}),
          ...(record.schedule.lastFailedAt ? { syncFailedAt: record.schedule.lastFailedAt } : {}),
          ...(record.schedule.lastFailure ? { syncFailure: record.schedule.lastFailure } : {}),
        }
      : {}),
    ...(account.lastError === undefined ? {} : { lastError: account.lastError }),
  });

const toEvent = (record: EventRecord) =>
  new CalendarEvent({
    id: record.id,
    version: record.version,
    provider: record.provider,
    title: record.title,
    start: record.start,
    end: record.end,
    allDay: record.allDay,
    ...(record.location === undefined ? {} : { location: record.location }),
    ...(record.notes === undefined ? {} : { notes: record.notes }),
    members: record.members,
    ownerId: record.ownerId,
    deleted: record.deleted,
    createdAt: record.createdAt,
    ...(record.createdBy === undefined ? {} : { createdBy: record.createdBy }),
    updatedAt: record.updatedAt,
    ...(record.updatedBy === undefined ? {} : { updatedBy: record.updatedBy }),
    ...(record.history
      ? {
          history: record.history.map(
            (entry) =>
              new HistoryEntry({
                version: entry.version,
                updatedAt: entry.updatedAt,
                ...(entry.updatedBy === undefined ? {} : { updatedBy: entry.updatedBy }),
                changes: entry.changes,
              }),
          ),
        }
      : {}),
  });

const toLocal = (draft: EventDraft) =>
  new LocalRecord({
    title: draft.title.trim(),
    start: draft.start,
    end: draft.end,
    allDay: draft.allDay,
    ...(draft.location?.trim() ? { location: draft.location.trim() } : {}),
    ...(draft.notes?.trim() ? { notes: draft.notes.trim() } : {}),
    members: draft.members,
  });

/**
 * The shared calendar: each account's calendars and their sync settings, and the events. It never
 * syncs: Sync now, and the first sync after calendars are chosen, queue IntegrationManager's
 * `sync-account` job.
 */
export const CalendarManagerLive = Manager.layer(
  CalendarManager,
  Effect.gen(function* () {
    const users = yield* UserAccess;
    // Operations every provider shares use the default; discovering reaches the provider, so it
    // chooses the implementation by the account's provider.
    const calendar = yield* CalendarAccess;
    const providers = yield* Strategy.of(CalendarAccess);
    const syncs = yield* SyncAccountJob.Client;

    const queueSync = (accountId: number) =>
      Effect.gen(function* () {
        const requestedAt = yield* DateTime.now;
        yield* syncs.enqueue(
          { accountId, requestedAt },
          { id: `${accountId}/${DateTime.formatIso(requestedAt)}` },
        );
      }).pipe(Effect.orDie);

    /** The account, if it is the member's and connected. */
    const connected = (memberId: number, accountId: number) =>
      Effect.gen(function* () {
        const account = yield* users.account(accountId).pipe(Effect.orDie);
        if (Option.isNone(account) || account.value.memberId !== memberId) {
          return yield* new AccountNotFound({ id: accountId });
        }
        if (account.value.status !== "connected") {
          return yield* new CalendarRejected({
            reason: "not-connected",
            message: "This account isn't connected. Reconnect it on the account page.",
          });
        }
        return account.value;
      });

    const current = (account: AccountRecord) =>
      Effect.map(calendar.calendars([account.id]).pipe(Effect.orDie), ([record]) =>
        toCalendars(account, record),
      );

    const manageCalendars = Effect.fn("CalendarManager.manageCalendars")(function* (
      memberId: number,
      command: CalendarCommand,
    ) {
      const account = yield* connected(memberId, command.accountId);
      switch (command._tag) {
        case "discover": {
          const opened = yield* users.open(account.id).pipe(Effect.orDie);
          if (Option.isNone(opened)) {
            return yield* new CalendarRejected({
              reason: "not-connected",
              message: "This account isn't connected. Reconnect it on the account page.",
            });
          }
          yield* CalendarAccess.use((access) =>
            access.discover({
              accountId: account.id,
              login: account.label,
              secret: opened.value.secret,
            }),
          ).pipe(
            Effect.provide(providers.select(account.provider)),
            Effect.catchTags({
              CredentialsRevoked: () =>
                Effect.fail(
                  new CalendarRejected({
                    reason: "credentials-revoked",
                    message: "The provider no longer accepts this account. Reconnect it.",
                  }),
                ),
              CalendarAccessError: (error) =>
                Effect.logWarning("Discovering calendars failed", error).pipe(
                  Effect.andThen(
                    Effect.fail(
                      new CalendarRejected({
                        reason: "provider-unavailable",
                        message: "The provider couldn't be reached. Try again in a moment.",
                      }),
                    ),
                  ),
                ),
            }),
          );
          return yield* current(account);
        }
        case "configure": {
          const [before] = yield* calendar.calendars([account.id]).pipe(Effect.orDie);
          const known = new Set(
            (before?.calendars ?? []).filter((each) => !each.gone).map((each) => each.id),
          );
          if (command.calendarIds.some((id) => !known.has(id))) {
            return yield* new CalendarRejected({
              reason: "unknown-calendar",
              message: "One of those calendars isn't on this account.",
            });
          }
          const { settings } = command;
          const after = yield* calendar
            .configure(
              memberId,
              account.id,
              new SetupRecord({
                calendarIds: command.calendarIds,
                intervalMinutes: settings.intervalMinutes,
                lookBackDays: settings.lookBackDays,
                lookAheadDays: settings.lookAheadDays,
              }),
            )
            .pipe(Effect.orDie);
          // The first configure: catch up at once rather than wait for the sweep.
          if (!before?.schedule) yield* queueSync(account.id);
          return toCalendars(account, after);
        }
        case "sync": {
          yield* queueSync(account.id);
          return yield* current(account);
        }
      }
    });

    const queryCalendars = Effect.fn("CalendarManager.queryCalendars")(function* (
      memberId: number,
    ) {
      const accounts = (yield* users.accounts(memberId).pipe(Effect.orDie)).filter(
        (account) => account.status !== "removing",
      );
      const records = yield* calendar
        .calendars(accounts.map((account) => account.id))
        .pipe(Effect.orDie);
      return accounts.map((account) =>
        toCalendars(
          account,
          records.find((record) => record.accountId === account.id),
        ),
      );
    });

    const invalid = (message: string) => new EventRejected({ reason: "invalid", message });
    const readOnly = () =>
      new EventRejected({
        reason: "read-only",
        message: "This event comes from Google or iCloud. Change it there.",
      });
    const check = (draft: EventDraft) =>
      DateTime.isLessThan(draft.end, draft.start)
        ? Effect.fail(invalid("An event can't end before it starts."))
        : draft.title.trim() === ""
          ? Effect.fail(invalid("An event needs a title."))
          : Effect.void;

    const one = (eventId: number) =>
      calendar.events(new QueryRecord({ ids: [eventId], deleted: true })).pipe(
        Effect.orDie,
        Effect.map((records) => records[0]),
      );

    const manageEvents = Effect.fn("CalendarManager.manageEvents")(function* (
      actorId: number,
      command: EventCommand,
    ) {
      const notFound = (id: number) => Effect.fail(new EventNotFound({ id }));
      switch (command._tag) {
        case "create": {
          yield* check(command.draft);
          return toEvent(
            yield* calendar.createEvent(actorId, toLocal(command.draft)).pipe(Effect.orDie),
          );
        }
        case "update": {
          yield* check(command.draft);
          const updated = yield* calendar
            .updateEvent(actorId, command.eventId, toLocal(command.draft))
            .pipe(
              Effect.catchTag("EventReadOnly", () => Effect.fail(readOnly())),
              Effect.catchTag("CalendarAccessError", (error) => Effect.die(error)),
            );
          return Option.isSome(updated) ? toEvent(updated.value) : yield* notFound(command.eventId);
        }
        case "delete": {
          const deleted = yield* calendar.deleteEvent(actorId, command.eventId).pipe(
            Effect.catchTag("EventReadOnly", () => Effect.fail(readOnly())),
            Effect.catchTag("CalendarAccessError", (error) => Effect.die(error)),
          );
          const record = deleted ? yield* one(command.eventId) : undefined;
          return record ? toEvent(record) : yield* notFound(command.eventId);
        }
        case "restore": {
          const record = yield* one(command.eventId);
          if (!record) return yield* notFound(command.eventId);
          if (record.provider !== "local") return yield* readOnly();
          const restored = yield* calendar
            .restoreEvent(actorId, command.eventId)
            .pipe(Effect.orDie);
          return Option.isSome(restored)
            ? toEvent(restored.value)
            : yield* notFound(command.eventId);
        }
        case "assign": {
          const assigned = yield* calendar
            .assignEvent(actorId, command.eventId, command.memberIds)
            .pipe(Effect.orDie);
          return Option.isSome(assigned)
            ? toEvent(assigned.value)
            : yield* notFound(command.eventId);
        }
      }
    });

    const queryEvents = Effect.fn("CalendarManager.queryEvents")(function* (query: EventQuery) {
      // No query reads the whole calendar: it needs ids or a range.
      if (!query.ids && !query.range) return [];
      const records = yield* calendar
        .events(
          new QueryRecord({
            ...(query.ids ? { ids: query.ids } : {}),
            ...(query.range
              ? { range: new RangeRecord({ from: query.range.from, to: query.range.to }) }
              : {}),
            ...(query.memberIds ? { memberIds: query.memberIds } : {}),
            ...(query.providers ? { providers: query.providers } : {}),
            ...(query.deleted === undefined ? {} : { deleted: query.deleted }),
            ...(query.history === undefined ? {} : { history: query.history }),
          }),
        )
        .pipe(Effect.orDie);
      return records.map(toEvent);
    });

    return { manageCalendars, queryCalendars, manageEvents, queryEvents };
  }),
);
