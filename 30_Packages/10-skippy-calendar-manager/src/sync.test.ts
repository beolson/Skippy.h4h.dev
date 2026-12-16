import {
  CalendarAccessProvider,
  CalendarAccessSchedule,
  CalendarAccessError,
  CredentialsRevoked,
  DigestResult,
  DueRecord,
  IngestResult,
} from "@h4hkit/skippy-calendar-access-contract";
import { CalendarManagerSync as Sync } from "@h4hkit/skippy-calendar-manager-contract";
import { ResourceAccess, Strategy } from "@h4hkit/service-ifx";
import {
  AccountRecord,
  OpenAccount,
  UserAccessAccounts,
  UserAccessCredentials,
} from "@h4hkit/skippy-user-access-contract";
import { DateTime, Effect, Layer, Option, Redacted } from "effect";
import { WorkflowEngine } from "effect/workflow";
import { describe, expect, test } from "vite-plus/test";
import { CalendarManagerSyncLive } from "./index";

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
  due: ReadonlyArray<number>,
  options: {
    connected?: boolean;
    revoked?: boolean;
    digestFails?: boolean;
    claimFails?: boolean;
    stuck?: number;
  } = {},
) => {
  const users = Layer.mergeAll(
    ResourceAccess.succeed(UserAccessAccounts, {
      list: () => Effect.die("unused"),
      get: () => Effect.succeed(Option.none()),
      recordFailure: (id, reason) => Effect.sync(() => void calls.push(`failed ${id} ${reason}`)),
      remove: () => Effect.die("unused"),
    }),
    ResourceAccess.succeed(UserAccessCredentials, {
      authorize: () => Effect.die("unused"),
      connect: () => Effect.die("unused"),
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
    }),
  );
  // The schedule is one for every provider; only ingest and digest are chosen by provider.
  const schedule = ResourceAccess.succeed(CalendarAccessSchedule, {
    migrate: () => Effect.void,
    calendars: () => Effect.succeed([]),
    configure: () => Effect.die("unused"),
    requestSync: () => Effect.die("unused"),
    claimDue: () =>
      options.claimFails
        ? Effect.fail(new CalendarAccessError({ message: "The database is unavailable." }))
        : Effect.succeed(due.map((accountId) => new DueRecord({ accountId, dueAt }))),
    recordSync: (id, _at, counts) =>
      Effect.sync(
        () =>
          void calls.push(
            `record ${id}: ${counts.landed} landed, ${counts.upserted} upserted, ${counts.removed} removed`,
          ),
      ),
    recordSyncFailure: (id, _at, reason) =>
      Effect.sync(() => void calls.push(`record failure ${id}: ${reason}`)),
    removeAccount: () => Effect.die("unused"),
    removeMember: () => Effect.die("unused"),
  });
  const provider = (name: string) =>
    ResourceAccess.succeed(CalendarAccessProvider, {
      discover: () => Effect.die("unused"),
      ingest: (request) =>
        Effect.suspend(() => {
          calls.push(`${name} ingest ${request.syncId} ${request.login}`);
          if (options.stuck === request.accountId) return Effect.never;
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
  return CalendarManagerSyncLive.pipe(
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

/** Syncs, then leaves the workflows it started, which it doesn't wait for, time to finish. */
const sync = (layer: Layer.Layer<Sync>) =>
  Effect.runPromise(
    Sync.use((m) => m.sync()).pipe(
      Effect.tap(() => Effect.sleep("50 millis")),
      Effect.provide(layer),
    ),
  );

describe("calendar-manager/sync", () => {
  test("ingests then digests with the account's provider, then records it", async () => {
    const calls: Array<string> = [];
    const outcome = await sync(setup(calls, [11]));
    expect(outcome.started).toBe(1);
    expect(calls).toEqual([
      "apple ingest 11/2026-12-12T10:00:00.000Z apple@example.com",
      "apple digest 7",
      "record 11: 3 landed, 2 upserted, 1 removed",
    ]);
  });

  test("a failed sync records why on the schedule", async () => {
    const calls: Array<string> = [];
    await sync(setup(calls, [10], { digestFails: true }));
    expect(calls).toEqual([
      "google ingest 10/2026-12-12T10:00:00.000Z google@example.com",
      "google digest 7",
      "record failure 10: The account's changes could not be applied. The database is unavailable.",
    ]);
  });

  test("a revoked credential marks the account failed and stops", async () => {
    const calls: Array<string> = [];
    await sync(setup(calls, [10], { revoked: true }));
    expect(calls).toEqual([
      "google ingest 10/2026-12-12T10:00:00.000Z google@example.com",
      "failed 10 token revoked",
    ]);
  });

  test("an account that isn't connected ends its sync at once", async () => {
    const calls: Array<string> = [];
    const outcome = await sync(setup(calls, [10], { connected: false }));
    expect(outcome.started).toBe(1);
    expect(calls).toEqual([]);
  });

  test("syncs every due account, each with its own provider", async () => {
    const calls: Array<string> = [];
    const outcome = await sync(setup(calls, [10, 11]));
    expect(outcome.started).toBe(2);
    expect(calls.filter((call) => call.startsWith("record")).toSorted()).toEqual([
      "record 10: 3 landed, 2 upserted, 1 removed",
      "record 11: 3 landed, 2 upserted, 1 removed",
    ]);
    expect(
      calls.filter((call) => call.includes("ingest")).map((call) => call.split(" ")[0]),
    ).toEqual(expect.arrayContaining(["google", "apple"]));
  });

  test("a slow account doesn't hold up the others", async () => {
    const calls: Array<string> = [];
    await sync(setup(calls, [10, 11], { stuck: 10 }));
    expect(calls.filter((call) => call.startsWith("record"))).toEqual([
      "record 11: 3 landed, 2 upserted, 1 removed",
    ]);
  });

  test("does nothing when nothing is due, and fails when that can't be read", async () => {
    const calls: Array<string> = [];
    expect((await sync(setup(calls, []))).started).toBe(0);
    expect(calls).toEqual([]);
    const error = await Effect.runPromise(
      Effect.flip(Sync.use((m) => m.sync())).pipe(
        Effect.provide(setup(calls, [], { claimFails: true })),
      ),
    );
    expect(error._tag).toBe("SyncFailed");
  });
});
