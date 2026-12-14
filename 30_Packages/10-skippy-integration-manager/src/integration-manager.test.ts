import {
  CalendarAccessProvider,
  CalendarAccessSchedule,
  CalendarAccessError,
  CredentialsRevoked,
  DigestResult,
  DueRecord,
  IngestResult,
} from "@h4hkit/skippy-calendar-access-contract";
import {
  IntegrationManagerCleanup as Cleanup,
  IntegrationManagerSync as Sync,
  SyncRequest,
} from "@h4hkit/skippy-integration-manager-contract";
import { ResourceAccess, Strategy } from "@h4hkit/service-ifx";
import { AccountRecord, OpenAccount, UserAccess } from "@h4hkit/skippy-user-access-contract";
import { DateTime, Effect, Layer, Option, Redacted } from "effect";
import { WorkflowEngine } from "effect/workflow";
import { describe, expect, test } from "vite-plus/test";
import { IntegrationManagerCleanupLive, IntegrationManagerSyncLive } from "./index";

const dueAt = DateTime.makeUnsafe("2026-12-12T10:00:00Z");
const account = (id: number, provider: "google" | "apple") =>
  new AccountRecord({
    id,
    memberId: 1,
    provider,
    label: `${provider}@example.com`,
    status: "connected",
    scopes: [],
    features: [],
  });

const setup = (
  calls: Array<string>,
  options: { connected?: boolean; revoked?: boolean; digestFails?: boolean } = {},
) => {
  const users = ResourceAccess.succeed(UserAccess, {
    migrate: () => Effect.void,
    authorize: () => Effect.die("unused"),
    connect: () => Effect.die("unused"),
    member: () => Effect.succeed(Option.none()),
    accounts: (memberId) =>
      Effect.succeed(memberId === 1 ? [account(10, "google"), account(11, "apple")] : []),
    account: () => Effect.succeed(Option.none()),
    open: (id) =>
      Effect.succeed(
        options.connected === false
          ? Option.none()
          : Option.some(
              new OpenAccount({
                account: account(id, id === 11 ? "apple" : "google"),
                secret: Redacted.make("s"),
              }),
            ),
      ),
    disconnect: () => Effect.die("unused"),
    recordFailure: (id, reason) => Effect.sync(() => void calls.push(`failed ${id} ${reason}`)),
    removeAccount: (id) => Effect.sync(() => (calls.push(`user remove ${id}`), Option.none())),
    addMember: () => Effect.die("unused"),
    members: () => Effect.succeed([]),
    memberByObjectId: () => Effect.die("unused"),
    updateMember: () => Effect.die("unused"),
    inviteGuest: () => Effect.die("unused"),
    recordSignIn: () => Effect.die("unused"),
    removeMember: () => Effect.die("unused"),
  });
  // The schedule is one for every provider; only ingest and digest are chosen by provider.
  const schedule = ResourceAccess.succeed(CalendarAccessSchedule, {
    migrate: () => Effect.void,
    calendars: () => Effect.succeed([]),
    configure: () => Effect.die("unused"),
    claimDue: () =>
      Effect.succeed([
        new DueRecord({ accountId: 10, dueAt }),
        new DueRecord({ accountId: 11, dueAt }),
      ]),
    recordSync: (id, _at, counts) =>
      Effect.sync(
        () =>
          void calls.push(
            `record ${id}: ${counts.landed} landed, ${counts.upserted} upserted, ${counts.removed} removed`,
          ),
      ),
    recordSyncFailure: (id, _at, reason) =>
      Effect.sync(() => void calls.push(`record failure ${id}: ${reason}`)),
    removeAccount: (id) => Effect.sync(() => void calls.push(`calendar remove ${id}`)),
    removeMember: (id) => Effect.sync(() => void calls.push(`calendar remove member ${id}`)),
  });
  const provider = (name: string) =>
    ResourceAccess.succeed(CalendarAccessProvider, {
      discover: () => Effect.die("unused"),
      ingest: (request) =>
        Effect.suspend(() => {
          calls.push(`${name} ingest ${request.syncId} ${request.login}`);
          return options.revoked
            ? Effect.fail(new CredentialsRevoked({ message: "token revoked" }))
            : Effect.succeed(new IngestResult({ batchId: 7, landed: 3, full: true }));
        }),
      digest: (batchId) =>
        Effect.suspend(() => {
          calls.push(`${name} digest ${batchId}`);
          return options.digestFails
            ? Effect.fail(new CalendarAccessError({ message: "The database is unavailable." }))
            : Effect.succeed(new DigestResult({ upserted: 2, removed: 1, skipped: 0 }));
        }),
    });
  return Layer.mergeAll(IntegrationManagerSyncLive, IntegrationManagerCleanupLive).pipe(
    Layer.provide([
      users,
      schedule,
      Strategy.layer(CalendarAccessProvider, {
        google: provider("google"),
        apple: provider("apple"),
      }),
      WorkflowEngine.layerMemory,
    ]),
  );
};

const run = <A, E>(
  effect: Effect.Effect<A, E, Sync | Cleanup>,
  layer: Layer.Layer<Sync | Cleanup>,
) => Effect.runPromise(effect.pipe(Effect.provide(layer)));

describe("integration-manager", () => {
  test("a sync ingests then digests with the account's provider, then records it", async () => {
    const calls: Array<string> = [];
    const outcome = await run(
      Sync.use((m) => m.sync(new SyncRequest({ accountId: 11, dueAt }))),
      setup(calls),
    );
    expect(outcome).toMatchObject({ status: "synced", landed: 3, upserted: 2, removed: 1 });
    expect(calls).toEqual([
      "apple ingest 11/2026-12-12T10:00:00.000Z apple@example.com",
      "apple digest 7",
      "record 11: 3 landed, 2 upserted, 1 removed",
    ]);
  });

  test("a failed sync records why on the schedule, then fails", async () => {
    const calls: Array<string> = [];
    const result = await Effect.runPromise(
      Sync.use((m) => m.sync(new SyncRequest({ accountId: 10, dueAt }))).pipe(
        Effect.provide(setup(calls, { digestFails: true })),
        Effect.flip,
      ),
    );
    expect(result).toMatchObject({ _tag: "SyncFailed", accountId: 10 });
    expect(calls).toEqual([
      "google ingest 10/2026-12-12T10:00:00.000Z google@example.com",
      "google digest 7",
      "record failure 10: The account's changes could not be applied. The database is unavailable.",
    ]);
  });

  test("a revoked credential marks the account failed and stops", async () => {
    const calls: Array<string> = [];
    const outcome = await run(
      Sync.use((m) => m.sync(new SyncRequest({ accountId: 10, dueAt }))),
      setup(calls, { revoked: true }),
    );
    expect(outcome.status).toBe("credentials-revoked");
    expect(calls).toEqual([
      "google ingest 10/2026-12-12T10:00:00.000Z google@example.com",
      "failed 10 token revoked",
    ]);
  });

  test("an account that isn't connected ends the sync at once", async () => {
    const calls: Array<string> = [];
    const outcome = await run(
      Sync.use((m) => m.sync(new SyncRequest({ accountId: 10, dueAt }))),
      setup(calls, { connected: false }),
    );
    expect(outcome.status).toBe("account-removed");
    expect(calls).toEqual([]);
  });

  test("sweep starts every due sync", async () => {
    const calls: Array<string> = [];
    const outcome = await run(
      Sync.use((m) => Effect.tap(m.sweep(dueAt), () => Effect.sleep("50 millis"))),
      setup(calls),
    );
    expect(outcome.started).toBe(2);
    expect(calls.filter((call) => call.includes("record")).toSorted()).toEqual([
      "record 10: 3 landed, 2 upserted, 1 removed",
      "record 11: 3 landed, 2 upserted, 1 removed",
    ]);
    // Each sync ingests through its own account's provider.
    expect(
      calls.filter((call) => call.includes("ingest")).map((call) => call.split(" ")[0]),
    ).toEqual(expect.arrayContaining(["google", "apple"]));
  });

  test("removing an account removes its calendar data first", async () => {
    const calls: Array<string> = [];
    await run(
      Cleanup.use((m) => m.removeAccount(10)),
      setup(calls),
    );
    expect(calls).toEqual(["calendar remove 10", "user remove 10"]);
  });

  test("removing a member removes each of their accounts, then their tags", async () => {
    const calls: Array<string> = [];
    await run(
      Cleanup.use((m) => m.removeMember(1)),
      setup(calls),
    );
    expect(calls).toEqual([
      "calendar remove 10",
      "user remove 10",
      "calendar remove 11",
      "user remove 11",
      "calendar remove member 1",
    ]);
  });
});
