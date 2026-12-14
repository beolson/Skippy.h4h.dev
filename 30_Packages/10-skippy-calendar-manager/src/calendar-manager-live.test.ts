import {
  AccountCalendarsRecord,
  CalendarAccess,
  CalendarRecord,
  CredentialsRevoked,
  EventReadOnly,
  EventRecord,
  ScheduleRecord,
  SyncCounts,
} from "@h4hkit/skippy-calendar-access-contract";
import {
  CalendarManager,
  EventDraft,
  SyncSettings,
} from "@h4hkit/skippy-calendar-manager-contract";
import { SyncAccountJob } from "@h4hkit/skippy-integration-manager-contract";
import { Job, JobQueue, ResourceAccess, Strategy } from "@h4hkit/service-ifx";
import { AccountRecord, OpenAccount, UserAccess } from "@h4hkit/skippy-user-access-contract";
import { DateTime, Effect, Layer, Option, Redacted } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { CalendarManagerLive } from "./calendar-manager-live";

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

const usersStub = ResourceAccess.succeed(UserAccess, {
  migrate: () => Effect.void,
  authorize: () => Effect.die("unused"),
  connect: () => Effect.die("unused"),
  member: () => Effect.succeed(Option.none()),
  accounts: () => Effect.succeed(accounts),
  account: (id) => Effect.succeed(Option.fromUndefinedOr(accounts.find((a) => a.id === id))),
  open: (id) =>
    Effect.succeed(
      Option.map(
        Option.fromUndefinedOr(accounts.find((a) => a.id === id && a.status === "connected")),
        (a) => new OpenAccount({ account: a, secret: Redacted.make(`secret-${id}`) }),
      ),
    ),
  disconnect: () => Effect.die("unused"),
  recordFailure: () => Effect.void,
  removeAccount: () => Effect.die("unused"),
  addMember: () => Effect.die("unused"),
  members: () => Effect.succeed([]),
  memberByObjectId: () => Effect.die("unused"),
  updateMember: () => Effect.die("unused"),
  inviteGuest: () => Effect.die("unused"),
  recordSignIn: () => Effect.die("unused"),
  removeMember: () => Effect.die("unused"),
});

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
const calendarStub = (name: string, calls: Array<string>, scheduled: Set<number>) =>
  ResourceAccess.succeed(CalendarAccess, {
    migrate: () => Effect.void,
    discover: (request) =>
      Effect.suspend(() => {
        calls.push(`${name} discover ${request.accountId} ${Redacted.value(request.secret)}`);
        return request.accountId === 11 && name === "apple" && calls.includes("revoke")
          ? Effect.fail(new CredentialsRevoked({ message: "no" }))
          : Effect.succeed([]);
      }),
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
        calls.push(`${name} configure ${accountId} ${setup.calendarIds.join()}`);
        scheduled.add(accountId);
        return new AccountCalendarsRecord({ accountId, calendars: [] });
      }),
    claimDue: () => Effect.succeed([]),
    recordSync: () => Effect.void,
    recordSyncFailure: () => Effect.void,
    ingest: () => Effect.die("unused"),
    digest: () => Effect.die("unused"),
    removeAccount: () => Effect.void,
    removeMember: () => Effect.void,
    events: (query) =>
      Effect.succeed(
        (query.ids ?? [])
          .filter((id) => id < 100)
          .map((id) => event(id, id === 2 ? "google" : "local", id === 3)),
      ),
    createEvent: (actorId, local) => Effect.succeed(event(5, "local", false, local.title, actorId)),
    updateEvent: (_actor, id) =>
      id === 2 ? Effect.fail(new EventReadOnly({ id })) : Effect.succeed(Option.none()),
    deleteEvent: (_actor, id) => Effect.succeed(id === 1),
    restoreEvent: (_actor, id) => Effect.succeed(Option.some(event(id, "local"))),
    assignEvent: () => Effect.succeed(Option.none()),
  });

const run = async <A, E>(
  effect: Effect.Effect<A, E, CalendarManager>,
  calls: Array<string> = [],
) => {
  const scheduled = new Set<number>([10]);
  const strategy = Strategy.layer(
    CalendarAccess,
    {
      google: calendarStub("google", calls, scheduled),
      apple: calendarStub("apple", calls, scheduled),
    },
    { default: "google" },
  );
  return Effect.runPromise(
    Effect.gen(function* () {
      const result = yield* effect;
      const queue = yield* JobQueue;
      const queued: Array<unknown> = [];
      yield* queue
        .take(SyncAccountJob.name, (item) => Effect.sync(() => void queued.push(item)))
        .pipe(Effect.timeoutOption("20 millis"));
      return { result, queued };
    }).pipe(
      Effect.provide(
        CalendarManagerLive.pipe(
          Layer.provide([usersStub, strategy, Job.client(SyncAccountJob)]),
          Layer.provideMerge(Job.queueMemory),
        ),
      ),
    ),
  );
};

const settings = new SyncSettings({ intervalMinutes: 15, lookBackDays: 30, lookAheadDays: 183 });

describe("CalendarManagerLive", () => {
  test("discovers with the account's own provider and credential", async () => {
    const calls: Array<string> = [];
    await run(
      CalendarManager.use((m) =>
        Effect.zip(
          m.manageCalendars(1, { _tag: "discover", accountId: 11 }),
          m.manageCalendars(1, { _tag: "discover", accountId: 10 }),
        ),
      ),
      calls,
    );
    expect(calls).toEqual(["apple discover 11 secret-11", "google discover 10 secret-10"]);
  });

  test("a revoked credential, a failed account and someone else's account are refused", async () => {
    const calls = ["revoke"];
    const revoked = await run(
      Effect.flip(
        CalendarManager.use((m) => m.manageCalendars(1, { _tag: "discover", accountId: 11 })),
      ),
      calls,
    );
    expect(revoked.result).toMatchObject({
      _tag: "CalendarRejected",
      reason: "credentials-revoked",
    });
    const failed = await run(
      Effect.flip(
        CalendarManager.use((m) => m.manageCalendars(1, { _tag: "sync", accountId: 12 })),
      ),
    );
    expect(failed.result).toMatchObject({ _tag: "CalendarRejected", reason: "not-connected" });
    const other = await run(
      Effect.flip(
        CalendarManager.use((m) => m.manageCalendars(2, { _tag: "sync", accountId: 10 })),
      ),
    );
    expect(other.result).toMatchObject({ _tag: "AccountNotFound", id: 10 });
  });

  test("the first configure queues a sync; later ones don't; unknown calendars are refused", async () => {
    const first = await run(
      CalendarManager.use((m) =>
        m.manageCalendars(1, { _tag: "configure", accountId: 11, calendarIds: [111], settings }),
      ),
    );
    expect(first.queued).toHaveLength(1);
    const later = await run(
      CalendarManager.use((m) =>
        m.manageCalendars(1, { _tag: "configure", accountId: 10, calendarIds: [110], settings }),
      ),
    );
    expect(later.queued).toHaveLength(0);
    const unknown = await run(
      Effect.flip(
        CalendarManager.use((m) =>
          m.manageCalendars(1, { _tag: "configure", accountId: 10, calendarIds: [999], settings }),
        ),
      ),
    );
    expect(unknown.result).toMatchObject({ reason: "unknown-calendar" });
  });

  test("queryCalendars leaves out accounts being removed, and carries the last error", async () => {
    const { result } = await run(CalendarManager.use((m) => m.queryCalendars(1)));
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
    const created = await run(
      CalendarManager.use((m) => m.manageEvents(7, { _tag: "create", draft })),
    );
    expect(created.result).toMatchObject({ title: "Pizza", ownerId: 7 });

    const backwards = new EventDraft({
      title: draft.title,
      start: draft.start,
      end: DateTime.subtract(now, { hours: 1 }),
      allDay: false,
      members: draft.members,
    });
    const invalid = await run(
      Effect.flip(
        CalendarManager.use((m) => m.manageEvents(7, { _tag: "create", draft: backwards })),
      ),
    );
    expect(invalid.result).toMatchObject({ _tag: "EventRejected", reason: "invalid" });

    const synced = await run(
      Effect.flip(
        CalendarManager.use((m) => m.manageEvents(7, { _tag: "update", eventId: 2, draft })),
      ),
    );
    expect(synced.result).toMatchObject({ _tag: "EventRejected", reason: "read-only" });
    const restoreSynced = await run(
      Effect.flip(CalendarManager.use((m) => m.manageEvents(7, { _tag: "restore", eventId: 2 }))),
    );
    expect(restoreSynced.result).toMatchObject({ reason: "read-only" });

    const missing = await run(
      Effect.flip(CalendarManager.use((m) => m.manageEvents(7, { _tag: "delete", eventId: 50 }))),
    );
    expect(missing.result).toMatchObject({ _tag: "EventNotFound", id: 50 });
    const deleted = await run(
      CalendarManager.use((m) => m.manageEvents(7, { _tag: "delete", eventId: 1 })),
    );
    expect(deleted.result).toMatchObject({ id: 1 });
  });

  test("a query without ids or a range finds nothing", async () => {
    const { result } = await run(
      CalendarManager.use((m) => m.queryEvents({ memberIds: [1] } as never)),
    );
    expect(result).toEqual([]);
  });
});
