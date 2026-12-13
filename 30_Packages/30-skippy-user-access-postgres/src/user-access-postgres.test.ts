import { randomBytes } from "node:crypto";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import {
  AuthorizeRequest,
  MemberChanges,
  MemberDraft,
  UserAccess,
} from "@h4hkit/skippy-user-access-contract";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { ConfigProvider, DateTime, Effect, Layer, Option, Redacted } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { fakeHttp, fakeIdToken, testCipher } from "./testing";
import { make, UserAccessPostgres } from "./user-access-postgres";

const google = {
  clientId: "client-1",
  clientSecret: Redacted.make("shh"),
  redirectUri: "http://localhost:5173/accounts/google/callback",
};

// authorize never touches the database.
const noDatabase = {} as EffectPgDatabase;

describe("authorize", () => {
  test("Google: a consent URL for the features' scopes, with an encrypted state", async () => {
    const cipher = testCipher();
    const access = make(noDatabase, {
      cipher,
      google: Option.some(google),
      http: fakeHttp(() => "network-error").layer,
    });
    const record = await Effect.runPromise(
      access.authorize(
        new AuthorizeRequest({
          memberId: 7,
          provider: "google",
          features: ["calendar.read", "calendar.write"],
          loginHint: "pat@example.com",
        }),
      ),
    );
    expect(record._tag).toBe("redirect");
    const url = new URL(record._tag === "redirect" ? record.url : "");
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    const params = Object.fromEntries(url.searchParams);
    expect(params).toMatchObject({
      client_id: "client-1",
      redirect_uri: google.redirectUri,
      response_type: "code",
      scope:
        "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events openid email",
      access_type: "offline",
      include_granted_scopes: "true",
      prompt: "consent",
      login_hint: "pat@example.com",
    });
    expect(params["state"]).toMatch(/^v1\.k1\./);
    const state = JSON.parse(await Effect.runPromise(cipher.decrypt(params["state"] ?? "")));
    expect(state).toMatchObject({ memberId: 7, features: ["calendar.read", "calendar.write"] });
    expect(state.expiresAt - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(state.expiresAt - Date.now()).toBeLessThanOrEqual(10 * 60_000);
  });

  test("Apple: the app-specific password instructions", async () => {
    const access = make(noDatabase, {
      cipher: testCipher(),
      google: Option.none(),
      http: fakeHttp(() => "network-error").layer,
    });
    const record = await Effect.runPromise(
      access.authorize(
        new AuthorizeRequest({ memberId: 7, provider: "apple", features: ["calendar.read"] }),
      ),
    );
    expect(record).toEqual({
      _tag: "password",
      instructionsUrl: "https://support.apple.com/en-us/102654",
    });
  });

  test("Google without its configuration, or an unknown feature, is an error", async () => {
    const access = make(noDatabase, {
      cipher: testCipher(),
      google: Option.none(),
      http: fakeHttp(() => "network-error").layer,
    });
    const notConfigured = await Effect.runPromise(
      Effect.flip(
        access.authorize(
          new AuthorizeRequest({ memberId: 7, provider: "google", features: ["calendar.read"] }),
        ),
      ),
    );
    expect(notConfigured.message).toContain("Google isn't configured");
    const unknown = await Effect.runPromise(
      Effect.flip(
        access.authorize(
          new AuthorizeRequest({ memberId: 7, provider: "apple", features: ["mail.send"] }),
        ),
      ),
    );
    expect(unknown.message).toContain("mail.send");
  });
});

/** Needs `DB_URI` (for example from a running `just dev`); skipped without it. */
test.skipIf(process.env["DB_URI"] === undefined)(
  "migrates, adds members, connects, opens, disconnects and removes accounts",
  async () => {
    const config = ConfigProvider.layerAdd(
      ConfigProvider.fromUnknown({ CREDENTIALS_KEY: randomBytes(32).toString("base64") }),
      { asPrimary: true },
    );
    const live = Layer.merge(UserAccessPostgres, DatabaseUtilityPostgres).pipe(
      Layer.provide(DatabaseUtilityPostgres),
      Layer.provide(config),
    );
    const suffix = crypto.randomUUID();

    await Effect.runPromise(
      Effect.gen(function* () {
        const users = yield* UserAccess;
        yield* users.migrate();
        yield* users.migrate(); // a second run has nothing to do

        const draft = (displayName: string) =>
          new MemberDraft({ displayName, color: "teal", role: "member" });
        const pat = yield* users.addMember(Option.none(), draft(`Pat ${suffix}`));
        const alex = yield* users.addMember(Option.some(pat.id), draft(`Alex ${suffix}`));
        expect(yield* users.member(pat.id)).toEqual(Option.some(pat));
        const mine = (yield* users.members()).filter((m) => m.displayName.endsWith(suffix));
        expect(mine.map((m) => m.displayName)).toEqual([`Alex ${suffix}`, `Pat ${suffix}`]);

        // The same database, with fake providers.
        const { drizzle } = yield* DatabaseUtility;
        const revoked: Array<string> = [];
        const http = fakeHttp((request) => {
          if (request.url.hostname === "caldav.icloud.com") return { status: 207, body: "" };
          if (request.url.pathname === "/revoke") {
            revoked.push(request.body);
            return { status: 200 };
          }
          return {
            status: 200,
            body: {
              refresh_token: "1//refresh",
              scope: "openid https://www.googleapis.com/auth/calendar.readonly",
              id_token: fakeIdToken({ email: "alex@example.com" }),
            },
          };
        });
        const access = make(drizzle, {
          cipher: testCipher(),
          google: Option.some(google),
          http: http.layer,
        });

        // Apple
        const apple = yield* access.connect(pat.id, {
          _tag: "password",
          appleId: "pat@icloud.com",
          appPassword: Redacted.make("abcd-efgh-ijkl-mnop"),
        });
        expect(apple).toMatchObject({
          memberId: pat.id,
          provider: "apple",
          label: "pat@icloud.com",
          status: "connected",
          scopes: ["caldav"],
          features: ["calendar.read", "calendar.write"],
        });
        const opened = yield* access.open(apple.id);
        expect(Option.map(opened, (o) => Redacted.value(o.secret))).toEqual(
          Option.some("abcd-efgh-ijkl-mnop"),
        );

        yield* access.recordFailure(apple.id, "revoked", yield* DateTime.now);
        expect(yield* access.account(apple.id)).toMatchObject(
          Option.some({ status: "failed", lastError: "revoked" }),
        );
        expect(Option.isNone(yield* access.open(apple.id))).toBe(true);

        // Connecting again keeps the row, and clears the failure.
        const again = yield* access.connect(pat.id, {
          _tag: "password",
          appleId: "pat@icloud.com",
          appPassword: Redacted.make("qrst-uvwx-yzab-cdef"),
        });
        expect(again.id).toBe(apple.id);
        expect(again.status).toBe("connected");
        expect(again.lastError).toBeUndefined();

        // Google, through authorize's state
        const auth = yield* access.authorize(
          new AuthorizeRequest({
            memberId: alex.id,
            provider: "google",
            features: ["calendar.read"],
          }),
        );
        const state = new URL(auth._tag === "redirect" ? auth.url : "").searchParams.get("state");
        const wrongMember = yield* Effect.flip(
          access.connect(pat.id, { _tag: "oauth", state: state ?? "", code: "c" }),
        );
        expect(wrongMember).toMatchObject({ reason: "bad-credentials" });
        const garbled = yield* Effect.flip(
          access.connect(alex.id, { _tag: "oauth", state: "garbled", code: "c" }),
        );
        expect(garbled).toMatchObject({ reason: "expired-state" });
        const googleAccount = yield* access.connect(alex.id, {
          _tag: "oauth",
          state: state ?? "",
          code: "c",
        });
        expect(googleAccount).toMatchObject({
          provider: "google",
          label: "alex@example.com",
          features: ["calendar.read"],
        });

        expect((yield* users.accounts(pat.id)).map((a) => a.id)).toEqual([apple.id]);

        // Disconnect
        const gone = yield* access.disconnect(googleAccount.id);
        expect(gone).toMatchObject(Option.some({ status: "removing", scopes: [], features: [] }));
        expect(revoked).toEqual(["token=1%2F%2Frefresh"]);
        expect(Option.isNone(yield* access.open(googleAccount.id))).toBe(true);

        // Remove
        const removed = yield* users.removeAccount(apple.id);
        expect(removed).toMatchObject(Option.some({ id: apple.id, scopes: ["caldav"] }));
        expect(Option.isNone(yield* users.removeAccount(apple.id))).toBe(true);
        expect(Option.isNone(yield* users.account(apple.id))).toBe(true);
        yield* users.removeAccount(googleAccount.id);
      }).pipe(Effect.provide(live)),
    );
  },
);

/** Needs `DB_URI`; skipped without it. The directory is the local one, as in dev and UAT. */
test.skipIf(process.env["DB_URI"] === undefined)(
  "invites, binds, changes and removes members",
  async () => {
    const config = ConfigProvider.layerAdd(
      ConfigProvider.fromUnknown({ CREDENTIALS_KEY: randomBytes(32).toString("base64") }),
      { asPrimary: true },
    );
    const live = UserAccessPostgres.pipe(
      Layer.provide(DatabaseUtilityPostgres),
      Layer.provide(config),
    );
    const run = crypto.randomUUID().slice(0, 8);
    const email = `Kid-${run}@Skippy.test`;

    await Effect.runPromise(
      Effect.gen(function* () {
        const users = yield* UserAccess;
        yield* users.migrate();

        const manager = yield* users.addMember(
          Option.none(),
          new MemberDraft({
            displayName: `Manager ${run}`,
            color: "sky",
            role: "manager",
            objectId: `oid-${run}`,
          }),
        );
        expect(manager).toMatchObject({
          role: "manager",
          objectId: `oid-${run}`,
          status: "active",
        });
        expect(yield* users.memberByObjectId(`oid-${run}`)).toEqual(Option.some(manager));

        // Added with an email, then invited: bound to the local directory's object id.
        const kid = yield* users.addMember(
          Option.some(manager.id),
          new MemberDraft({ displayName: `Kid ${run}`, color: "pink", role: "member", email }),
        );
        expect(kid.objectId).toBeUndefined();
        const invited = yield* users.inviteGuest(manager.id, kid.id, email);
        expect(invited).toMatchObject(
          Option.some({ email, objectId: `dev:kid-${run}@skippy.test` }),
        );
        // The email is unique among active members, whatever its case.
        const taken = yield* Effect.flip(
          users.addMember(
            Option.some(manager.id),
            new MemberDraft({
              displayName: "Twin",
              color: "lime",
              role: "member",
              email: email.toLowerCase(),
            }),
          ),
        );
        expect(taken._tag).toBe("EmailTaken");

        const changed = yield* users.updateMember(
          manager.id,
          kid.id,
          new MemberChanges({ color: "violet", displayName: `Kiddo ${run}` }),
        );
        expect(changed).toMatchObject(
          Option.some({ color: "violet", displayName: `Kiddo ${run}` }),
        );

        // Once signed in, the email can't change.
        yield* users.recordSignIn(kid.id, yield* DateTime.now);
        const moved = yield* Effect.flip(users.inviteGuest(manager.id, kid.id, `other-${email}`));
        expect(moved._tag).toBe("DirectoryRejected");

        const removed = yield* users.removeMember(manager.id, kid.id, "keep");
        expect(removed).toMatchObject(Option.some({ status: "removed" }));
        expect(Option.getOrThrow(removed).email).toBeUndefined();
        // Still found by its object id, so sign-in can tell it was removed.
        expect(yield* users.memberByObjectId(`dev:kid-${run}@skippy.test`)).toMatchObject(
          Option.some({ status: "removed" }),
        );
        expect(
          Option.isNone(yield* users.updateMember(manager.id, kid.id, new MemberChanges({}))),
        ).toBe(true);
        expect(Option.isNone(yield* users.removeMember(manager.id, -1, "keep"))).toBe(true);

        // Invited again later: the new member takes over the Entra user from the removed one.
        const again = yield* users.addMember(
          Option.some(manager.id),
          new MemberDraft({ displayName: `Kid again ${run}`, color: "pink", role: "member" }),
        );
        yield* users.inviteGuest(manager.id, again.id, `kid-${run}@skippy.test`);
        expect(yield* users.memberByObjectId(`dev:kid-${run}@skippy.test`)).toMatchObject(
          Option.some({ id: again.id, status: "active" }),
        );
        expect(yield* users.member(kid.id)).toMatchObject(Option.some({ status: "removed" }));
        expect(Option.getOrThrow(yield* users.member(kid.id)).objectId).toBeUndefined();
      }).pipe(Effect.provide(live)),
    );
  },
);
