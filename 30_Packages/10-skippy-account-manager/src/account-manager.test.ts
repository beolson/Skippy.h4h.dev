import {
  AccountManagerLinks as Links,
  AccountManagerMembers as Members,
  AccountManagerSession as Session,
  Identity,
} from "@h4hkit/skippy-account-manager-contract";
import {
  RemoveAccountJob,
  RemoveMemberJob,
  SyncAccountJob,
} from "@h4hkit/skippy-integration-manager-contract";
import { Job, JobQueue, ResourceAccess } from "@h4hkit/service-ifx";
import {
  AccountRecord,
  CredentialsRejected,
  DirectoryRejected,
  EmailTaken,
  MemberRecord,
  UserAccessMembers,
  UserAccessAccounts,
  UserAccessCredentials,
} from "@h4hkit/skippy-user-access-contract";
import { ConfigProvider, DateTime, Effect, Layer, Option, Redacted } from "effect";
import { describe, expect, test } from "vite-plus/test";
import {
  AccountManagerLinksLive,
  AccountManagerMembersLive,
  AccountManagerSessionLive,
} from "./index";

const ann = new MemberRecord({
  id: 1,
  displayName: "Ann",
  color: "teal",
  role: "manager",
  email: "ann@example.com",
  objectId: "oid-ann",
  status: "active",
  signedInAt: DateTime.makeUnsafe("2026-12-01T00:00:00Z"),
});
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

/** A copy of a member with some fields changed. */
const changed = (member: MemberRecord, changes: object) =>
  new MemberRecord(Object.assign({}, member, changes));

/**
 * A stand-in for the user-access packages, which this package must not depend on. Its members are
 * kept in `members`, starting with Ann, a manager who has signed in.
 */
const usersStub = (
  calls: Array<string>,
  account = googleAccount(["calendar.read"]),
  members: Array<MemberRecord> = [ann],
) =>
  Layer.mergeAll(
    ResourceAccess.succeed(UserAccessMembers, {
      migrate: () => Effect.void,
      get: (id) => Effect.succeed(id === 1 ? Option.some(ann) : Option.none()),
      add: (_actor, draft) =>
        Effect.suspend(() => {
          const taken = members.some(
            (m) => m.status === "active" && draft.email && m.email === draft.email,
          );
          if (taken) return Effect.fail(new EmailTaken({ email: draft.email ?? "" }));
          // As UserAccess does: a removed member gives up their Entra user to the new one.
          members.forEach((m, index) => {
            if (m.status === "removed" && draft.objectId && m.objectId === draft.objectId) {
              const { objectId: _released, ...rest } = m;
              members[index] = new MemberRecord(rest);
            }
          });
          const added = new MemberRecord(
            Object.assign({ id: members.length + 1, status: "active" as const }, draft),
          );
          members.push(added);
          calls.push(`addMember ${draft.displayName} ${draft.role} ${draft.color}`);
          return Effect.succeed(added);
        }),
      list: () => Effect.sync(() => [...members]),
      byObjectId: (objectId) =>
        Effect.sync(() => Option.fromUndefinedOr(members.find((m) => m.objectId === objectId))),
      update: (_actor, memberId, changes) =>
        Effect.sync(() => {
          const index = members.findIndex((m) => m.id === memberId);
          const current = members[index];
          if (current === undefined) return Option.none();
          const updated = changed(
            current,
            Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)),
          );
          members[index] = updated;
          return Option.some(updated);
        }),
      invite: (_actor, memberId, email) =>
        Effect.suspend(() => {
          calls.push(`invite ${memberId} ${email}`);
          if (email.endsWith("@refused.test")) {
            return Effect.fail(new DirectoryRejected({ message: "Entra said no." }));
          }
          const index = members.findIndex((m) => m.id === memberId);
          const current = members[index];
          if (current === undefined) return Effect.succeed(Option.none());
          const invited = changed(current, { email, objectId: `dev:${email}` });
          members[index] = invited;
          return Effect.succeed(Option.some(invited));
        }),
      recordSignIn: (memberId) => Effect.sync(() => void calls.push(`signedIn ${memberId}`)),
      remove: (_actor, memberId, events) =>
        Effect.sync(() => {
          calls.push(`removeMember ${memberId} ${events}`);
          const index = members.findIndex((m) => m.id === memberId);
          const current = members[index];
          if (current === undefined) return Option.none();
          const { email: _email, ...rest } = current;
          const removed = new MemberRecord({ ...rest, status: "removed" });
          members[index] = removed;
          return Option.some(removed);
        }),
    }),
    ResourceAccess.succeed(UserAccessAccounts, {
      list: () => Effect.succeed([account]),
      get: (id) => Effect.succeed(id === account.id ? Option.some(account) : Option.none()),
      recordFailure: () => Effect.void,
      remove: () => Effect.succeed(Option.none()),
    }),
    ResourceAccess.succeed(UserAccessCredentials, {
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
      open: () => Effect.succeed(Option.none()),
      disconnect: (id) => Effect.sync(() => (calls.push(`disconnect ${id}`), Option.some(account))),
    }),
  );

const run = <A, E>(
  effect: Effect.Effect<A, E, Members | Links | Session>,
  users: Layer.Layer<UserAccessMembers | UserAccessAccounts | UserAccessCredentials>,
  features = "calendar.read",
  bootstrap = "",
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const result = yield* effect;
      const queue = yield* JobQueue;
      // What was queued, by job name.
      const queued: Array<string> = [];
      for (const name of [SyncAccountJob.name, RemoveAccountJob.name, RemoveMemberJob.name]) {
        yield* queue
          .take(name, (item) =>
            Effect.sync(() => void queued.push(`${name} ${JSON.stringify(item)}`)),
          )
          .pipe(Effect.timeoutOption("20 millis"));
      }
      return { result, queued };
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          AccountManagerMembersLive,
          AccountManagerLinksLive,
          AccountManagerSessionLive,
        ).pipe(
          Layer.provide([
            users,
            Job.client(SyncAccountJob),
            Job.client(RemoveAccountJob),
            Job.client(RemoveMemberJob),
          ]),
          Layer.provideMerge(Job.queueMemory),
        ),
      ),
      // RequiredFeatures, from configuration.
      Effect.provide(
        ConfigProvider.layerAdd(
          ConfigProvider.fromUnknown({
            REQUIRED_FEATURES: features,
            BOOTSTRAP_MANAGER_EMAILS: bootstrap,
          }),
          { asPrimary: true },
        ),
      ),
    ),
  );

describe("links", () => {
  test("begin asks UserAccess for the required features", async () => {
    const calls: Array<string> = [];
    const { result } = await run(
      Links.use((m) => m.begin(1, "google")),
      usersStub(calls),
    );
    expect(result).toMatchObject({ _tag: "redirect" });
    expect(calls).toEqual(["authorize google calendar.read "]);
  });

  test("complete connects, then queues a first sync", async () => {
    const { result, queued } = await run(
      Links.use((m) => m.complete(1, { _tag: "oauth", state: "s", code: "c" })),
      usersStub([]),
    );
    expect(result).toMatchObject({ id: 10, missing: [] });
    expect(queued).toHaveLength(1);
    expect(queued[0]).toContain("sync-account");
  });

  test("rejected credentials are LinkRejected", async () => {
    const error = await run(
      Effect.flip(
        Links.use((m) =>
          m.complete(1, { _tag: "password", appleId: "a", appPassword: Redacted.make("wrong") }),
        ),
      ),
      usersStub([]),
    );
    expect(error.result).toMatchObject({ _tag: "LinkRejected", reason: "bad-credentials" });
  });

  test("a feature the release adds shows as missing, and update asks for it", async () => {
    const calls: Array<string> = [];
    const { result } = await run(
      Links.use((m) => Effect.zip(m.get(1), m.update(1, 10))),
      usersStub(calls),
      "calendar.read",
    );
    expect(result[0].accounts[0]?.missing).toEqual([]);
    expect(result[1]).toMatchObject({ _tag: "upToDate" });

    const missing = await run(
      Links.use((m) => m.update(1, 10)),
      usersStub(calls, googleAccount([])),
    );
    expect(missing.result).toMatchObject({ _tag: "linkStarted" });
    expect(calls.at(-1)).toBe("authorize google calendar.read ann@example.com");
  });

  test("unlink disconnects at once and queues the removal; others' accounts are not found", async () => {
    const calls: Array<string> = [];
    const { result, queued } = await run(
      Links.use((m) => m.unlink(1, 10)),
      usersStub(calls),
    );
    expect(result).toBeUndefined();
    expect(calls).toEqual(["disconnect 10"]);
    expect(queued).toEqual(['remove-account {"accountId":10}']);

    const other = await run(Effect.flip(Links.use((m) => m.unlink(2, 10))), usersStub([]));
    expect(other.result).toMatchObject({ _tag: "AccountNotFound", id: 10 });
  });
});

describe("session", () => {
  test("a member bound to the object id signs in, and it is recorded", async () => {
    const calls: Array<string> = [];
    const { result } = await run(
      Session.use((m) => m.signIn(new Identity({ objectId: "oid-ann" }))),
      usersStub(calls),
    );
    expect(result).toMatchObject({ id: 1, displayName: "Ann", signIn: "active" });
    expect(calls).toEqual(["signedIn 1"]);
  });

  test("a bootstrap email becomes a manager; anyone else is turned away", async () => {
    const calls: Array<string> = [];
    const members: Array<MemberRecord> = [];
    const { result } = await run(
      Session.use((m) =>
        m.signIn(new Identity({ objectId: "oid-boss", email: "Boss@Example.com", name: "Boss" })),
      ),
      usersStub(calls, undefined, members),
      "calendar.read",
      "someone@example.com, boss@example.com",
    );
    expect(result).toMatchObject({ displayName: "Boss", role: "manager", color: "tomato" });
    expect(members[0]).toMatchObject({ objectId: "oid-boss", email: "boss@example.com" });

    const stranger = await run(
      Effect.flip(
        Session.use((m) =>
          m.signIn(new Identity({ objectId: "oid-x", email: "stranger@example.com" })),
        ),
      ),
      usersStub([]),
      "calendar.read",
      "boss@example.com",
    );
    expect(stranger.result).toMatchObject({ _tag: "SignInRejected", reason: "not-invited" });
  });

  test("a removed member is turned away", async () => {
    const removed = changed(ann, { id: 2, objectId: "oid-gone", status: "removed" });
    const { result } = await run(
      Effect.flip(Session.use((m) => m.signIn(new Identity({ objectId: "oid-gone" })))),
      usersStub([], undefined, [ann, removed]),
    );
    expect(result).toMatchObject({ _tag: "SignInRejected", reason: "removed" });
  });

  test("a removed bootstrap manager comes back as a new manager", async () => {
    const gone = changed(ann, { id: 2, objectId: "oid-boss", status: "removed", role: "manager" });
    const members = [ann, gone];
    const { result } = await run(
      Session.use((m) =>
        m.signIn(new Identity({ objectId: "oid-boss", email: "boss@example.com", name: "Boss" })),
      ),
      usersStub([], undefined, members),
      "calendar.read",
      "boss@example.com",
    );
    expect(result).toMatchObject({ id: 3, role: "manager", status: "active" });
    expect(members[1]?.objectId).toBeUndefined();
  });
});

describe("members", () => {
  const kid = new MemberRecord({
    id: 2,
    displayName: "Kid",
    color: "pink",
    role: "member",
    status: "active",
  });

  test("members are listed and added, with the first unused color", async () => {
    const calls: Array<string> = [];
    const { result } = await run(
      Members.use((m) => Effect.zip(m.list(), m.add(1, { displayName: " Ben ", role: "member" }))),
      usersStub(calls),
    );
    expect(result[0].map((member) => member.displayName)).toEqual(["Ann"]);
    expect(result[0][0]).toMatchObject({ color: "teal", role: "manager", signIn: "active" });
    expect(result[1]).toMatchObject({ id: 2, displayName: "Ben", color: "tomato", signIn: "none" });
    expect(calls).toEqual(["addMember Ben member tomato"]);
  });

  test("only a manager may manage members", async () => {
    const { result } = await run(
      Effect.flip(Members.use((m) => m.update(2, 1, { color: "lime" }))),
      usersStub([], undefined, [ann, kid]),
    );
    expect(result).toMatchObject({ _tag: "MemberRejected", reason: "forbidden" });
  });

  test("adding with an email invites at once; a refused invitation keeps the member", async () => {
    const calls: Array<string> = [];
    const members = [ann];
    const { result } = await run(
      Members.use((m) =>
        m.add(1, {
          displayName: "Ben",
          email: "ben@example.com",
          role: "member",
          color: "violet",
        }),
      ),
      usersStub(calls, undefined, members),
    );
    expect(result).toMatchObject({ email: "ben@example.com", signIn: "invited", color: "violet" });
    expect(calls).toEqual(["addMember Ben member violet", "invite 2 ben@example.com"]);

    const refused = await run(
      Effect.flip(
        Members.use((m) =>
          m.add(1, {
            displayName: "Cy",
            email: "cy@refused.test",
            role: "member",
          }),
        ),
      ),
      usersStub([], undefined, members),
    );
    expect(refused.result).toMatchObject({ reason: "invite-failed", message: "Entra said no." });
    expect(members.map((m) => m.displayName)).toEqual(["Ann", "Ben", "Cy"]);

    const taken = await run(
      Effect.flip(
        Members.use((m) =>
          m.add(1, {
            displayName: "Ben again",
            email: "ben@example.com",
            role: "member",
          }),
        ),
      ),
      usersStub([], undefined, members),
    );
    expect(taken.result).toMatchObject({ reason: "email-taken" });
  });

  test("updates a member's color, name and role", async () => {
    const { result } = await run(
      Members.use((m) => m.update(1, 2, { color: "amber", displayName: "Kiddo", role: "manager" })),
      usersStub([], undefined, [ann, kid]),
    );
    expect(result).toMatchObject({ color: "amber", displayName: "Kiddo", role: "manager" });
  });

  test("the last manager can't be demoted or removed, and no one removes themselves", async () => {
    const demote = await run(
      Effect.flip(Members.use((m) => m.update(1, 1, { role: "member" }))),
      usersStub([], undefined, [ann, kid]),
    );
    expect(demote.result).toMatchObject({ reason: "last-manager" });
    const self = await run(
      Effect.flip(Members.use((m) => m.remove(1, 1, "keep"))),
      usersStub([], undefined, [ann, kid]),
    );
    expect(self.result).toMatchObject({ reason: "self-remove" });
  });

  test("removing keeps the events, or queues their removal", async () => {
    const calls: Array<string> = [];
    const kept = await run(
      Members.use((m) => m.remove(1, 2, "keep")),
      usersStub(calls, undefined, [ann, kid]),
    );
    expect(kept.result).toMatchObject({ id: 2, status: "removed" });
    expect(kept.queued).toEqual([]);
    expect(calls).toEqual(["removeMember 2 keep"]);

    const removed = await run(
      Members.use((m) => m.remove(1, 2, "remove")),
      usersStub([], undefined, [ann, kid]),
    );
    expect(removed.queued).toEqual(['remove-member {"memberId":2}']);

    const gone = await run(
      Effect.flip(Members.use((m) => m.remove(1, 9, "keep"))),
      usersStub([], undefined, [ann, kid]),
    );
    expect(gone.result).toMatchObject({ reason: "not-found" });
  });
});
