import {
  AccountCalendarsRecord,
  CalendarAccessEvents,
  CalendarAccessProvider,
  CalendarAccessSchedule,
  CalendarRecord,
  CredentialsRevoked,
  EventReadOnly,
  EventRecord,
  ScheduleRecord,
  SyncCounts,
} from "@h4hkit/skippy-calendar-access-contract";
import {
  CalendarManagerCalendars as Calendars,
  CalendarManagerEvents as Events,
  EventDraft,
  SyncCalendarsJob,
  SyncSettings,
} from "@h4hkit/skippy-calendar-manager-contract";
import { Job, JobQueue, ResourceAccess, Strategy } from "@h4hkit/service-ifx";
import {
  AccountRecord,
  OpenAccount,
  UserAccessAccounts,
  UserAccessCredentials,
} from "@h4hkit/skippy-user-access-contract";
import { DateTime, Effect, Layer, Option, Redacted } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { CalendarManagerCalendarsLive, CalendarManagerEventsLive } from "./index";

const now = DateTime.makeUnsafe("2026-12-12T10:00:00Z");
const account = (
  id: number,
  provider: "google" | "apple",
  status: AccountRecord["status"] = "connected",
) =>
  new AccountRecord({
    id,
    memberId: 1,
    provider,
    label: `${provider}@example.com`,
    status,
    scopes: [],
    features: [],
  });
const accounts = [account(10, "google"), account(11, "apple"), account(12, "google", "failed")];

const usersStub = Layer.mergeAll(
  ResourceAccess.succeed(UserAccessAccounts, {
    list: () => Effect.succeed(accounts),
    get: (id) => Effect.succeed(Option.fromUndefinedOr(accounts.find((a) => a.id === id))),
    recordFailure: () => Effect.void,
    remove: () => Effect.die("unused"),
  }),
  ResourceAccess.succeed(UserAccessCredentials, {
    authorize: () => Effect.die("unused"),
    connect: () => Effect.die("unused"),
    open: (id) =>
      Effect.succeed(
        Option.map(
          Option.fromUndefinedOr(accounts.find((a) => a.id === id && a.status === "connected")),
          (a) => new OpenAccount({ account: a, secret: Redacted.make(`secret-${id}`) }),
        ),
      ),
    disconnect: () => Effect.die("unused"),
  }),
);

const event = (
  id: number,
  provider: "local" | "google",
  deleted = false,
  title = "Swim",
  ownerId = 1,
) =>
  new EventRecord({
    id,
    version: 1,
    provider,
    title,
    start: now,
    end: DateTime.add(now, { hours: 1 }),
    allDay: false,
    members: [1],
    ownerId,
    deleted,
    createdAt: now,
    updatedAt: now,
  });

/** One stand-in per provider; each records what it was asked, under its name. */
const providerStub = (name: string, calls: Array<string>) =>
  ResourceAccess.succeed(CalendarAccessProvider, {
    discover: (request) =>
      Effect.suspend(() => {
        calls.push(`${name} discover ${request.accountId} ${Redacted.value(request.secret)}`);
        return request.accountId === 11 && name === "apple" && calls.includes("revoke")
          ? Effect.fail(new CredentialsRevoked({ message: "no" }))
          : Effect.succeed([]);
      }),
    ingest: () => Effect.die("unused"),
    digest: () => Effect.die("unused"),
  });

/** The schedule, the same for every provider. */
const scheduleStub = (calls: Array<string>, scheduled: Set<number>) =>
  ResourceAccess.succeed(CalendarAccessSchedule, {
    migrate: () => Effect.void,
    calendars: (ids) =>
      Effect.succeed(
        ids.map(
          (accountId) =>
            new AccountCalendarsRecord({
              accountId,
              calendars: [
                new CalendarRecord({
                  id: 100 + accountId,
                  accountId,
                  providerCalendarId: "c",
                  name: "Home",
                  selected: false,
                  gone: false,
                }),
              ],
              ...(scheduled.has(accountId)
                ? {
                    schedule: new ScheduleRecord({
                      intervalMinutes: 15,
                      lookBackDays: 30,
                      lookAheadDays: 183,
                      nextSyncAt: now,
                      lastSyncedAt: now,
                      lastSync: new SyncCounts({ landed: 40, upserted: 3, removed: 1 }),
                      ...(accountId === 10
                        ? { lastFailedAt: now, lastFailure: "Google refused (HTTP 403)." }
                        : {}),
                    }),
                  }
                : {}),
            }),
        ),
      ),
    configure: (_actor, accountId, setup) =>
      Effect.sync(() => {
        calls.push(`configure ${accountId} ${setup.calendarIds.join()}`);
        scheduled.add(accountId);
        return new AccountCalendarsRecord({ accountId, calendars: [] });
      }),
    requestSync: (accountId) => Effect.sync(() => void calls.push(`request ${accountId}`)),
    claimDue: () => Effect.succeed([]),
    recordSync: () => Effect.void,
    recordSyncFailure: () => Effect.void,
    removeAccount: () => Effect.void,
    removeMember: () => Effect.void,
  });

const eventsStub = ResourceAccess.succeed(CalendarAccessEvents, {
  list: (query) =>
    Effect.succeed(
      (query.ids ?? [])
        .filter((id) => id < 100)
        .map((id) => event(id, id === 2 ? "google" : "local", id === 3)),
    ),
  create: (actorId, local) => Effect.succeed(event(5, "local", false, local.title, actorId)),
  update: (_actor, id) =>
    id === 2 ? Effect.fail(new EventReadOnly({ id })) : Effect.succeed(Option.none()),
  delete: (_actor, id) => Effect.succeed(id === 1),
  restore: (_actor, id) => Effect.succeed(Option.some(event(id, "local"))),
  assign: () => Effect.succeed(Option.none()),
});

const run = async <A, E>(
  effect: Effect.Effect<A, E, Calendars | Events>,
  calls: Array<string> = [],
) => {
  const scheduled = new Set<number>([10]);
  const providers = Strategy.layer(CalendarAccessProvider, {
    google: providerStub("google", calls),
    apple: providerStub("apple", calls),
  });
  return Effect.runPromise(
    Effect.gen(function* () {
      const result = yield* effect;
      const queue = yield* JobQueue;
      const queued: Array<unknown> = [];
      yield* queue
        .take(SyncCalendarsJob.name, (item) => Effect.sync(() => void queued.push(item)))
        .pipe(Effect.timeoutOption("20 millis"));
      return { result, queued };
    }).pipe(
      Effect.provide(
        Layer.mergeAll(CalendarManagerCalendarsLive, CalendarManagerEventsLive).pipe(
          Layer.provide([
            usersStub,
            providers,
            scheduleStub(calls, scheduled),
            eventsStub,
            Job.client(SyncCalendarsJob),
          ]),
          Layer.provideMerge(Job.queueMemory),
        ),
      ),
    ),
  );
};

const settings = new SyncSettings({ intervalMinutes: 15, lookBackDays: 30, lookAheadDays: 183 });

describe("calendar-manager", () => {
  test("discovers with the account's own provider and credential", async () => {
    const calls: Array<string> = [];
    await run(
      Calendars.use((m) => Effect.zip(m.discover(1, 11), m.discover(1, 10))),
      calls,
    );
    expect(calls).toEqual(["apple discover 11 secret-11", "google discover 10 secret-10"]);
  });

  test("a revoked credential, a failed account and someone else's account are refused", async () => {
    const calls = ["revoke"];
    const revoked = await run(Effect.flip(Calendars.use((m) => m.discover(1, 11))), calls);
    expect(revoked.result).toMatchObject({
      _tag: "CalendarRejected",
      reason: "credentials-revoked",
    });
    const failed = await run(Effect.flip(Calendars.use((m) => m.sync(1, 12))));
    expect(failed.result).toMatchObject({ _tag: "CalendarRejected", reason: "not-connected" });
    const other = await run(Effect.flip(Calendars.use((m) => m.sync(2, 10))));
    expect(other.result).toMatchObject({ _tag: "AccountNotFound", id: 10 });
  });

  test("the first configure queues a sync; later ones don't; unknown calendars are refused", async () => {
    const first = await run(Calendars.use((m) => m.configure(1, 11, [111], settings)));
    expect(first.queued).toHaveLength(1);
    const later = await run(Calendars.use((m) => m.configure(1, 10, [110], settings)));
    expect(later.queued).toHaveLength(0);
    const unknown = await run(
      Effect.flip(Calendars.use((m) => m.configure(1, 10, [999], settings))),
    );
    expect(unknown.result).toMatchObject({ reason: "unknown-calendar" });
  });

  test("sync now makes the account due, then queues the job", async () => {
    const calls: Array<string> = [];
    const { queued } = await run(
      Calendars.use((m) => m.sync(1, 10)),
      calls,
    );
    expect(calls).toEqual(["request 10"]);
    expect(queued).toEqual([{}]);
  });

  test("calendars.list leaves out accounts being removed, and carries the last error", async () => {
    const { result } = await run(Calendars.use((m) => m.list(1)));
    expect(
      result.map((each) => [each.accountId, each.provider, each.settings !== undefined]),
    ).toEqual([
      [10, "google", true],
      [11, "apple", false],
      [12, "google", false],
    ]);
    // The last finished sync's counts, and the failure since, for the member to see.
    expect(result[0]).toMatchObject({
      lastSync: { fetched: 40, addedOrChanged: 3, removed: 1 },
      syncFailedAt: now,
      syncFailure: "Google refused (HTTP 403).",
    });
  });

  test("events: synced ones are read-only, missing ones not found, bad drafts invalid", async () => {
    const draft = new EventDraft({
      title: "Pizza",
      start: now,
      end: DateTime.add(now, { hours: 1 }),
      allDay: false,
      members: [1],
    });
    const created = await run(Events.use((m) => m.create(7, draft)));
    expect(created.result).toMatchObject({ title: "Pizza", ownerId: 7 });

    const backwards = new EventDraft({
      title: draft.title,
      start: draft.start,
      end: DateTime.subtract(now, { hours: 1 }),
      allDay: false,
      members: draft.members,
    });
    const invalid = await run(Effect.flip(Events.use((m) => m.create(7, backwards))));
    expect(invalid.result).toMatchObject({ _tag: "EventRejected", reason: "invalid" });

    const synced = await run(Effect.flip(Events.use((m) => m.update(7, 2, draft))));
    expect(synced.result).toMatchObject({ _tag: "EventRejected", reason: "read-only" });
    const restoreSynced = await run(Effect.flip(Events.use((m) => m.restore(7, 2))));
    expect(restoreSynced.result).toMatchObject({ reason: "read-only" });

    const missing = await run(Effect.flip(Events.use((m) => m.delete(7, 50))));
    expect(missing.result).toMatchObject({ _tag: "EventNotFound", id: 50 });
    const deleted = await run(Events.use((m) => m.delete(7, 1)));
    expect(deleted.result).toMatchObject({ id: 1 });
  });

  test("a query without ids or a range finds nothing", async () => {
    const { result } = await run(Events.use((m) => m.list({ memberIds: [1] } as never)));
    expect(result).toEqual([]);
  });
});
