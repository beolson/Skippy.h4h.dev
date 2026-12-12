import { AccountManager } from "@h4hkit/skippy-account-manager-contract";
import { RemoveAccountJob, SyncAccountJob } from "@h4hkit/skippy-integration-manager-contract";
import { Job, JobQueue, ResourceAccess } from "@h4hkit/service-ifx";
import {
  AccountRecord,
  CredentialsRejected,
  MemberRecord,
  UserAccess,
} from "@h4hkit/skippy-user-access-contract";
import { ConfigProvider, Effect, Layer, Option, Redacted } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { AccountManagerLive } from "./account-manager-live";

const ann = new MemberRecord({ id: 1, displayName: "Ann" });
const googleAccount = (features: Array<string>) =>
  new AccountRecord({
    id: 10,
    memberId: 1,
    provider: "google",
    label: "ann@example.com",
    status: "connected",
    scopes: [],
    features,
  });

/** A stand-in for the user-access packages, which this package must not depend on. */
const usersStub = (calls: Array<string>, account = googleAccount(["calendar.read"])) =>
  ResourceAccess.succeed(UserAccess, {
    migrate: () => Effect.void,
    authorize: (request) =>
      Effect.sync(() => {
        calls.push(
          `authorize ${request.provider} ${request.features.join()} ${request.loginHint ?? ""}`,
        );
        return request.provider === "google"
          ? { _tag: "redirect" as const, url: "https://accounts.google.com/x" }
          : { _tag: "password" as const, instructionsUrl: "https://support.apple.com/x" };
      }),
    connect: (_memberId, proof) =>
      proof._tag === "password" && Redacted.value(proof.appPassword) === "wrong"
        ? Effect.fail(new CredentialsRejected({ reason: "bad-credentials", message: "No." }))
        : Effect.succeed(account),
    member: (id) => Effect.succeed(id === 1 ? Option.some(ann) : Option.none()),
    accounts: () => Effect.succeed([account]),
    account: (id) => Effect.succeed(id === account.id ? Option.some(account) : Option.none()),
    open: () => Effect.succeed(Option.none()),
    disconnect: (id) => Effect.sync(() => (calls.push(`disconnect ${id}`), Option.some(account))),
    recordFailure: () => Effect.void,
    removeAccount: () => Effect.succeed(Option.none()),
    addMember: (_actor, displayName) => Effect.succeed(new MemberRecord({ id: 2, displayName })),
    members: () => Effect.succeed([ann]),
  });

const run = <A, E>(
  effect: Effect.Effect<A, E, AccountManager>,
  users: Layer.Layer<UserAccess>,
  features = "calendar.read",
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const result = yield* effect;
      const queue = yield* JobQueue;
      // What was queued, by job name.
      const queued: Array<string> = [];
      for (const name of [SyncAccountJob.name, RemoveAccountJob.name]) {
        yield* queue
          .take(name, (item) =>
            Effect.sync(() => void queued.push(`${name} ${JSON.stringify(item)}`)),
          )
          .pipe(Effect.timeoutOption("20 millis"));
      }
      return { result, queued };
    }).pipe(
      Effect.provide(
        AccountManagerLive.pipe(
          Layer.provide([users, Job.client(SyncAccountJob), Job.client(RemoveAccountJob)]),
          Layer.provideMerge(Job.queueMemory),
        ),
      ),
      // RequiredFeatures, from configuration.
      Effect.provide(
        ConfigProvider.layerAdd(ConfigProvider.fromUnknown({ REQUIRED_FEATURES: features }), {
          asPrimary: true,
        }),
      ),
    ),
  );

describe("AccountManagerLive", () => {
  test("beginLink asks UserAccess for the required features", async () => {
    const calls: Array<string> = [];
    const { result } = await run(
      AccountManager.use((m) => m.manageAccount(1, { _tag: "beginLink", provider: "google" })),
      usersStub(calls),
    );
    expect(result).toMatchObject({ _tag: "linkStarted", start: { _tag: "redirect" } });
    expect(calls).toEqual(["authorize google calendar.read "]);
  });

  test("completeLink connects, then queues a first sync", async () => {
    const { result, queued } = await run(
      AccountManager.use((m) =>
        m.manageAccount(1, {
          _tag: "completeLink",
          proof: { _tag: "oauth", state: "s", code: "c" },
        }),
      ),
      usersStub([]),
    );
    expect(result).toMatchObject({ _tag: "linked", account: { id: 10, missing: [] } });
    expect(queued).toHaveLength(1);
    expect(queued[0]).toContain("sync-account");
  });

  test("rejected credentials are LinkRejected", async () => {
    const error = await run(
      Effect.flip(
        AccountManager.use((m) =>
          m.manageAccount(1, {
            _tag: "completeLink",
            proof: { _tag: "password", appleId: "a", appPassword: Redacted.make("wrong") },
          }),
        ),
      ),
      usersStub([]),
    );
    expect(error.result).toMatchObject({ _tag: "LinkRejected", reason: "bad-credentials" });
  });

  test("a feature the release adds shows as missing, and updateLink asks for it", async () => {
    const calls: Array<string> = [];
    const { result } = await run(
      AccountManager.use((m) =>
        Effect.zip(m.queryAccount(1), m.manageAccount(1, { _tag: "updateLink", accountId: 10 })),
      ),
      usersStub(calls),
      "calendar.read",
    );
    expect(result[0].accounts[0]?.missing).toEqual([]);
    expect(result[1]).toMatchObject({ _tag: "upToDate" });

    const missing = await run(
      AccountManager.use((m) => m.manageAccount(1, { _tag: "updateLink", accountId: 10 })),
      usersStub(calls, googleAccount([])),
    );
    expect(missing.result).toMatchObject({ _tag: "linkStarted" });
    expect(calls.at(-1)).toBe("authorize google calendar.read ann@example.com");
  });

  test("unlink disconnects at once and queues the removal; others' accounts are not found", async () => {
    const calls: Array<string> = [];
    const { result, queued } = await run(
      AccountManager.use((m) => m.manageAccount(1, { _tag: "unlink", accountId: 10 })),
      usersStub(calls),
    );
    expect(result).toEqual({ _tag: "unlinked", accountId: 10 });
    expect(calls).toEqual(["disconnect 10"]);
    expect(queued).toEqual(['remove-account {"accountId":10}']);

    const other = await run(
      Effect.flip(AccountManager.use((m) => m.manageAccount(2, { _tag: "unlink", accountId: 10 }))),
      usersStub([]),
    );
    expect(other.result).toMatchObject({ _tag: "AccountNotFound", id: 10 });
  });

  test("members are listed and added", async () => {
    const { result } = await run(
      AccountManager.use((m) =>
        Effect.zip(
          m.queryMembers(),
          m.manageMembers(Option.some(1), { _tag: "add", displayName: "Ben" }),
        ),
      ),
      usersStub([]),
    );
    expect(result[0].map((member) => member.displayName)).toEqual(["Ann"]);
    expect(result[1]).toMatchObject({ id: 2, displayName: "Ben" });
  });
});
