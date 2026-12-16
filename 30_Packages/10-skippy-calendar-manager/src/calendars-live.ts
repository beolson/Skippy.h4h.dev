import {
  type AccountCalendarsRecord,
  CalendarAccessProvider,
  CalendarAccessSchedule,
  SetupRecord,
} from "@h4hkit/skippy-calendar-access-contract";
import {
  AccountCalendars,
  AccountNotFound,
  Calendar,
  CalendarManagerCalendars,
  CalendarRejected,
  SyncCalendarsJob,
  SyncSettings,
  SyncSummary,
} from "@h4hkit/skippy-calendar-manager-contract";
import { Manager, Strategy } from "@h4hkit/service-ifx";
import {
  type AccountRecord,
  UserAccessAccounts,
  UserAccessCredentials,
} from "@h4hkit/skippy-user-access-contract";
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

/**
 * Each account's calendars and their sync settings. It never syncs: Sync now, and the first sync
 * after calendars are chosen, queue `SyncCalendarsJob` for CalendarManagerSync, in the worker.
 */
export const CalendarManagerCalendarsLive = Manager.layer(
  CalendarManagerCalendars,
  Effect.gen(function* () {
    const userAccounts = yield* UserAccessAccounts;
    const credentials = yield* UserAccessCredentials;
    // The schedule is the same for every provider; discovering reaches the provider, so it chooses
    // the implementation by the account's provider.
    const calendar = yield* CalendarAccessSchedule;
    const providers = yield* Strategy.of(CalendarAccessProvider);
    const syncs = yield* SyncCalendarsJob.Client;

    /** Syncs the account at once; it must be due already. If the job is lost, the timer finds it. */
    const queueSync = (accountId: number) =>
      Effect.gen(function* () {
        const requestedAt = yield* DateTime.now;
        yield* syncs.enqueue({}, { id: `${accountId}/${DateTime.formatIso(requestedAt)}` });
      }).pipe(Effect.orDie);

    /** The account, if it is the member's and connected. */
    const connected = (memberId: number, accountId: number) =>
      Effect.gen(function* () {
        const account = yield* userAccounts.get(accountId).pipe(Effect.orDie);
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

    const list = Effect.fn("CalendarManagerCalendars.list")(function* (memberId: number) {
      const accounts = (yield* userAccounts.list(memberId).pipe(Effect.orDie)).filter(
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

    const discover = Effect.fn("CalendarManagerCalendars.discover")(function* (
      memberId: number,
      accountId: number,
    ) {
      const account = yield* connected(memberId, accountId);
      const opened = yield* credentials.open(account.id).pipe(Effect.orDie);
      if (Option.isNone(opened)) {
        return yield* new CalendarRejected({
          reason: "not-connected",
          message: "This account isn't connected. Reconnect it on the account page.",
        });
      }
      yield* CalendarAccessProvider.use((access) =>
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
    });

    const configure = Effect.fn("CalendarManagerCalendars.configure")(function* (
      memberId: number,
      accountId: number,
      calendarIds: ReadonlyArray<number>,
      settings: SyncSettings,
    ) {
      const account = yield* connected(memberId, accountId);
      const [before] = yield* calendar.calendars([account.id]).pipe(Effect.orDie);
      const known = new Set(
        (before?.calendars ?? []).filter((each) => !each.gone).map((each) => each.id),
      );
      if (calendarIds.some((id) => !known.has(id))) {
        return yield* new CalendarRejected({
          reason: "unknown-calendar",
          message: "One of those calendars isn't on this account.",
        });
      }
      const after = yield* calendar
        .configure(
          memberId,
          account.id,
          new SetupRecord({
            calendarIds,
            intervalMinutes: settings.intervalMinutes,
            lookBackDays: settings.lookBackDays,
            lookAheadDays: settings.lookAheadDays,
          }),
        )
        .pipe(Effect.orDie);
      // The first configure makes the account due: catch up at once rather than wait for the timer.
      if (!before?.schedule) yield* queueSync(account.id);
      return toCalendars(account, after);
    });

    const sync = Effect.fn("CalendarManagerCalendars.sync")(function* (
      memberId: number,
      accountId: number,
    ) {
      const account = yield* connected(memberId, accountId);
      yield* calendar.requestSync(account.id).pipe(Effect.orDie);
      yield* queueSync(account.id);
      return yield* current(account);
    });

    return { list, discover, configure, sync };
  }),
);
