import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import {
  AccountRecord,
  type AuthorizationRecord,
  type AuthorizeRequest,
  CredentialsRejected,
  DirectoryRejected,
  EmailTaken,
  type MemberChanges,
  type MemberDraft,
  MemberRecord,
  OpenAccount,
  type ProofRecord,
  UserAccess,
  UserAccessError,
} from "@h4hkit/skippy-user-access-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { and, asc, eq, inArray, notInArray } from "drizzle-orm";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { Config, DateTime, Duration, Effect, type Layer, Option, Redacted, Schema } from "effect";
import { FetchHttpClient, type HttpClient } from "effect/http";
import { type Cipher, keyFromSecret, makeCipher } from "./crypto";
import { type GoogleOAuthConfig, makeGoogleOAuth } from "./google-oauth";
import {
  type Directory,
  type GraphDirectoryConfig,
  localDirectory,
  makeGraphDirectory,
} from "./graph-directory";
import { makeICloudLogin } from "./icloud-login";
import { withMigrationsFolder } from "./migrations";
import { appleScope, featuresCovered, type Provider, scopesFor } from "./scopes";
import { accountScopes, accounts, members } from "./schema";

/**
 * What `make` needs besides the database: the key, Google's client, the Entra directory, and how to
 * reach the web.
 */
export interface UserAccessSettings {
  readonly cipher: Cipher;
  readonly google: Option.Option<GoogleOAuthConfig>;
  readonly directory?: Directory; // the local one when left out
  readonly http: Layer.Layer<HttpClient.HttpClient>;
}

/** The providers' ids in the seeded `providers` lookup. */
const providerIds = { google: 2, apple: 3 } as const satisfies Record<Provider, number>;
const providerOf = (id: number): Provider => (id === providerIds.google ? "google" : "apple");

/** How long a member has to finish Google's consent. */
const stateLifetime = Duration.minutes(10);

/** The OAuth state: who asked, for what, until when. Encrypted, so it can't be forged. */
const OAuthState = Schema.fromJsonString(
  Schema.Struct({
    memberId: Schema.Int,
    features: Schema.Array(Schema.String),
    expiresAt: Schema.Number, // epoch millis
  }),
);

// The driver's error stays in `cause`, for logs and traces; callers see only what failed.
const accessError = (message: string) => (cause: unknown) =>
  new UserAccessError({ message, cause });

/** Keeps the contract's errors raised inside a transaction; anything else is the database's. */
const keepOr =
  (message: string) =>
  (error: unknown): UserAccessError | CredentialsRejected =>
    error instanceof UserAccessError || error instanceof CredentialsRejected
      ? error
      : accessError(message)(error);

type AccountRow = typeof accounts.$inferSelect;
type MemberRow = typeof members.$inferSelect;

const toMember = (row: MemberRow) =>
  new MemberRecord({
    id: row.id,
    displayName: row.displayName,
    color: row.color,
    role: row.role,
    status: row.status,
    ...(row.email === null ? {} : { email: row.email }),
    ...(row.entraObjectId === null ? {} : { objectId: row.entraObjectId }),
    ...(row.invitedAt === null ? {} : { invitedAt: DateTime.fromDateUnsafe(row.invitedAt) }),
    ...(row.signedInAt === null ? {} : { signedInAt: DateTime.fromDateUnsafe(row.signedInAt) }),
  });

/**
 * Postgres's unique_violation, on the given constraint or index. The driver's error wraps it: in
 * an Effect Cause (its `reasons`), a SqlError (`reason`) and plain `cause`s, down to pg's error.
 */
const isUniqueViolation = (error: unknown, name: string): boolean => {
  const seen = new Set<unknown>();
  const visit = (each: unknown): boolean => {
    if (typeof each !== "object" || each === null || seen.has(each)) return false;
    seen.add(each);
    const fields = each as {
      code?: unknown;
      constraint?: unknown;
      cause?: unknown;
      reason?: unknown;
      reasons?: unknown;
      error?: unknown;
      defect?: unknown;
    };
    if (fields.code === "23505" && fields.constraint === name) return true;
    const reasons = Array.isArray(fields.reasons) ? fields.reasons : [];
    return [fields.cause, fields.reason, fields.error, fields.defect, ...reasons].some(visit);
  };
  return visit(error);
};

const toAccount = (row: AccountRow, scopes: ReadonlyArray<string>) => {
  const provider = providerOf(row.providerId);
  return new AccountRecord({
    id: row.id,
    memberId: row.memberId,
    provider,
    label: row.label,
    status: row.status,
    ...(row.lastError === null ? {} : { lastError: row.lastError }),
    scopes,
    features: featuresCovered(provider, scopes),
  });
};

/** `UserAccess` over a Drizzle database. The layer calls this; tests call it with fakes. */
export const make = (db: EffectPgDatabase, settings: UserAccessSettings) => {
  const { cipher } = settings;
  const directory = settings.directory ?? localDirectory;
  const icloud = makeICloudLogin(settings.http);
  const google = Option.map(settings.google, (config) => makeGoogleOAuth(config, settings.http));
  const googleOrFail = Option.match(google, {
    onNone: () =>
      Effect.fail(
        new UserAccessError({
          message: "Google isn't configured: set GOOGLE_CLIENT_ID and the rest.",
        }),
      ),
    onSome: Effect.succeed,
  });

  /** The accounts' rows, each with its scopes, in the order given. */
  const withScopes = (rows: ReadonlyArray<AccountRow>) =>
    Effect.gen(function* () {
      if (rows.length === 0) return [];
      const scopeRows = yield* db
        .select({ accountId: accountScopes.accountId, scope: accountScopes.scope })
        .from(accountScopes)
        .where(
          inArray(
            accountScopes.accountId,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(asc(accountScopes.scope));
      return rows.map((row) =>
        toAccount(
          row,
          scopeRows.filter((each) => each.accountId === row.id).map((each) => each.scope),
        ),
      );
    });

  const findAccount = (accountId: number) =>
    Effect.gen(function* () {
      const rows = yield* db.select().from(accounts).where(eq(accounts.id, accountId));
      const [account] = yield* withScopes(rows);
      return Option.fromUndefinedOr(account);
    });

  /** What the provider granted, once it has checked the proof. */
  const checkProof = (memberId: number, proof: ProofRecord) =>
    Effect.gen(function* () {
      if (proof._tag === "password") {
        yield* icloud.check(proof.appleId, proof.appPassword);
        return {
          provider: "apple" as const,
          label: proof.appleId,
          secret: Option.some(proof.appPassword),
          scopes: [appleScope],
        };
      }
      const oauth = yield* googleOrFail;
      const expired = new CredentialsRejected({
        reason: "expired-state",
        message: "The link to Google expired. Start again.",
      });
      const state = yield* cipher.decrypt(proof.state).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(OAuthState)),
        Effect.mapError(() => expired),
      );
      const now = yield* DateTime.now;
      if (DateTime.toEpochMillis(now) > state.expiresAt) return yield* Effect.fail(expired);
      if (state.memberId !== memberId) {
        return yield* Effect.fail(
          new CredentialsRejected({
            reason: "bad-credentials",
            message: "This Google link was started by another member.",
          }),
        );
      }
      const grant = yield* oauth.redeem(proof.code);
      return {
        provider: "google" as const,
        label: grant.email,
        secret: grant.refreshToken,
        scopes: grant.scopes,
      };
    });

  /**
   * Frees an Entra user held by a removed member, so a new member can be bound to them: someone
   * removed and invited again, or a bootstrap manager who signs in after being removed. The
   * removed member keeps their name and color for old events' tags.
   */
  const release = (objectId: string) =>
    db
      .update(members)
      .set({ entraObjectId: null })
      .where(and(eq(members.entraObjectId, objectId), eq(members.status, "removed")))
      .pipe(Effect.mapError(accessError("The member could not be read.")));

  /**
   * Invites `email` to Entra for the member, and binds the member to the guest. Each step is safe to
   * repeat: Entra returns the existing user for an email it already knows.
   */
  const invite = (memberId: number, displayName: string, email: string, actorId: number) =>
    Effect.gen(function* () {
      const [current] = yield* db
        .select()
        .from(members)
        .where(eq(members.id, memberId))
        .pipe(Effect.mapError(accessError("The member could not be read.")));
      if (current === undefined) {
        return yield* Effect.fail(new UserAccessError({ message: `No member ${memberId}.` }));
      }
      // Once signed in, the member is who Entra says; a new email would be someone else.
      if (current.signedInAt !== null && current.email?.toLowerCase() !== email.toLowerCase()) {
        return yield* Effect.fail(
          new DirectoryRejected({
            message: "This member has signed in already; their email can't change.",
          }),
        );
      }
      const now = DateTime.toDateUtc(yield* DateTime.now);
      yield* db
        .update(members)
        .set({ email, updatedAt: now, updatedBy: actorId })
        .where(eq(members.id, memberId))
        .pipe(
          Effect.mapError((error) =>
            isUniqueViolation(error, "members_active_email")
              ? new EmailTaken({ email })
              : accessError("The member's email could not be stored.")(error),
          ),
        );
      const objectId = yield* directory.invite(email, displayName);
      yield* release(objectId);
      const [row] = yield* db
        .update(members)
        .set({ entraObjectId: objectId, invitedAt: now, updatedAt: now, updatedBy: actorId })
        .where(eq(members.id, memberId))
        .returning()
        .pipe(
          Effect.mapError((error) =>
            isUniqueViolation(error, "members_entra_object_id_key")
              ? new EmailTaken({ email })
              : accessError("The invitation could not be stored.")(error),
          ),
        );
      if (row === undefined) {
        return yield* Effect.fail(new UserAccessError({ message: `No member ${memberId}.` }));
      }
      return toMember(row);
    });

  return {
    migrate: Effect.fn("UserAccess.migrate")(function* () {
      // The journal goes in this access's schema, apart from every other access's.
      yield* withMigrationsFolder((migrationsFolder) =>
        migrate(db, { migrationsFolder, migrationsSchema: "user" }),
      ).pipe(Effect.mapError(accessError("Users could not be migrated.")));
    }),

    authorize: Effect.fn("UserAccess.authorize")(function* (request: AuthorizeRequest) {
      const { scopes, unknown } = scopesFor(request.provider, request.features);
      if (unknown.length > 0) {
        return yield* Effect.fail(
          new UserAccessError({ message: `Unknown features: ${unknown.join(", ")}.` }),
        );
      }
      if (request.provider === "apple") {
        return {
          _tag: "password",
          instructionsUrl: "https://support.apple.com/en-us/102654",
        } satisfies AuthorizationRecord as AuthorizationRecord;
      }
      const oauth = yield* googleOrFail;
      const now = yield* DateTime.now;
      const state = yield* cipher.encrypt(
        JSON.stringify({
          memberId: request.memberId,
          features: request.features,
          expiresAt: DateTime.toEpochMillis(DateTime.addDuration(now, stateLifetime)),
        }),
      );
      return {
        _tag: "redirect",
        url: oauth.consentUrl({ scopes, state, loginHint: request.loginHint }),
      } satisfies AuthorizationRecord as AuthorizationRecord;
    }),

    connect: Effect.fn("UserAccess.connect")(function* (memberId: number, proof: ProofRecord) {
      const [member] = yield* db
        .select({ id: members.id })
        .from(members)
        .where(eq(members.id, memberId))
        .pipe(Effect.mapError(accessError("The member could not be read.")));
      if (member === undefined) {
        return yield* Effect.fail(new UserAccessError({ message: `No member ${memberId}.` }));
      }
      const granted = yield* checkProof(memberId, proof);
      const providerId = providerIds[granted.provider];
      const secretCiphertext = yield* Option.match(granted.secret, {
        onNone: () => Effect.succeedNone,
        onSome: (secret) => Effect.asSome(cipher.encrypt(Redacted.value(secret))),
      });
      const now = DateTime.toDateUtc(yield* DateTime.now);

      const row = yield* db
        .transaction((tx) =>
          Effect.gen(function* () {
            // Google sends no refresh token when it has one out already: keep the one stored.
            const [existing] = yield* tx
              .select({ secretCiphertext: accounts.secretCiphertext })
              .from(accounts)
              .where(and(eq(accounts.memberId, memberId), eq(accounts.providerId, providerId)));
            const secret = Option.getOrNull(
              Option.orElse(secretCiphertext, () =>
                Option.fromNullOr(existing?.secretCiphertext ?? null),
              ),
            );
            if (secret === null) {
              return yield* Effect.fail(
                new CredentialsRejected({
                  reason: "bad-credentials",
                  message:
                    "Google sent no refresh token. Remove the app's access in your Google account and connect again.",
                }),
              );
            }
            const changes = {
              label: granted.label,
              secretCiphertext: secret,
              status: "connected" as const,
              lastError: null,
              updatedAt: now,
              updatedBy: memberId,
            };
            const [account] = yield* tx
              .insert(accounts)
              .values({ memberId, providerId, createdAt: now, createdBy: memberId, ...changes })
              .onConflictDoUpdate({
                target: [accounts.memberId, accounts.providerId],
                set: changes,
              })
              .returning();
            if (account === undefined) {
              return yield* Effect.fail(
                new UserAccessError({ message: "The account was not stored." }),
              );
            }
            // Replace the scopes, keeping when each still-granted one was first granted.
            yield* tx
              .delete(accountScopes)
              .where(
                granted.scopes.length === 0
                  ? eq(accountScopes.accountId, account.id)
                  : and(
                      eq(accountScopes.accountId, account.id),
                      notInArray(accountScopes.scope, [...granted.scopes]),
                    ),
              );
            if (granted.scopes.length > 0) {
              yield* tx
                .insert(accountScopes)
                .values(
                  granted.scopes.map((scope) => ({ accountId: account.id, scope, grantedAt: now })),
                )
                .onConflictDoNothing();
            }
            return account;
          }),
        )
        .pipe(Effect.mapError(keepOr("The account could not be stored.")));
      return toAccount(row, [...new Set(granted.scopes)].sort());
    }),

    member: Effect.fn("UserAccess.member")(function* (memberId: number) {
      const [row] = yield* db
        .select()
        .from(members)
        .where(eq(members.id, memberId))
        .pipe(Effect.mapError(accessError("The member could not be read.")));
      return Option.map(Option.fromUndefinedOr(row), toMember);
    }),

    accounts: Effect.fn("UserAccess.accounts")(function* (memberId: number) {
      return yield* db
        .select()
        .from(accounts)
        .where(eq(accounts.memberId, memberId))
        .orderBy(asc(accounts.providerId))
        .pipe(
          Effect.flatMap(withScopes),
          Effect.mapError(accessError("The member's accounts could not be read.")),
        );
    }),

    account: Effect.fn("UserAccess.account")(function* (accountId: number) {
      return yield* findAccount(accountId).pipe(
        Effect.mapError(accessError("The account could not be read.")),
      );
    }),

    open: Effect.fn("UserAccess.open")(function* (accountId: number) {
      const found = yield* findAccount(accountId).pipe(
        Effect.mapError(accessError("The account could not be read.")),
      );
      if (Option.isNone(found) || found.value.status !== "connected") return Option.none();
      const [row] = yield* db
        .select({ secretCiphertext: accounts.secretCiphertext })
        .from(accounts)
        .where(eq(accounts.id, accountId))
        .pipe(Effect.mapError(accessError("The account could not be read.")));
      if (row?.secretCiphertext == null) return Option.none();
      const secret = yield* cipher
        .decrypt(row.secretCiphertext)
        .pipe(Effect.mapError(accessError("The account's credential could not be decrypted.")));
      return Option.some(new OpenAccount({ account: found.value, secret: Redacted.make(secret) }));
    }),

    disconnect: Effect.fn("UserAccess.disconnect")(function* (accountId: number) {
      const [row] = yield* db
        .select()
        .from(accounts)
        .where(eq(accounts.id, accountId))
        .pipe(Effect.mapError(accessError("The account could not be read.")));
      if (row === undefined) return Option.none();

      // Best effort: the credential is wiped below whether or not Google confirms.
      if (providerOf(row.providerId) === "google" && row.secretCiphertext !== null) {
        const revoked = yield* Option.match(google, {
          onNone: () => Effect.succeed(false),
          onSome: (oauth) =>
            cipher.decrypt(row.secretCiphertext ?? "").pipe(
              Effect.flatMap((token) => oauth.revoke(Redacted.make(token))),
              Effect.orElseSucceed(() => false),
            ),
        });
        if (!revoked) {
          yield* Effect.logWarning("The Google token could not be revoked.", { accountId });
        }
      }

      const now = DateTime.toDateUtc(yield* DateTime.now);
      const [updated] = yield* db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.delete(accountScopes).where(eq(accountScopes.accountId, accountId));
            return yield* tx
              .update(accounts)
              .set({ status: "removing", secretCiphertext: null, updatedAt: now })
              .where(eq(accounts.id, accountId))
              .returning();
          }),
        )
        .pipe(Effect.mapError(accessError("The account could not be disconnected.")));
      return Option.map(Option.fromUndefinedOr(updated), (each) => toAccount(each, []));
    }),

    recordFailure: Effect.fn("UserAccess.recordFailure")(function* (
      accountId: number,
      reason: string,
      at: DateTime.Utc,
    ) {
      yield* db
        .update(accounts)
        .set({ status: "failed", lastError: reason, updatedAt: DateTime.toDateUtc(at) })
        .where(eq(accounts.id, accountId))
        .pipe(Effect.mapError(accessError("The account's failure could not be recorded.")));
    }),

    removeAccount: Effect.fn("UserAccess.removeAccount")(function* (accountId: number) {
      return yield* db
        .transaction((tx) =>
          Effect.gen(function* () {
            const scopes = yield* tx
              .delete(accountScopes)
              .where(eq(accountScopes.accountId, accountId))
              .returning({ scope: accountScopes.scope });
            const [removed] = yield* tx
              .delete(accounts)
              .where(eq(accounts.id, accountId))
              .returning();
            return Option.map(Option.fromUndefinedOr(removed), (row) =>
              toAccount(row, scopes.map((each) => each.scope).sort()),
            );
          }),
        )
        .pipe(Effect.mapError(accessError("The account could not be removed.")));
    }),

    addMember: Effect.fn("UserAccess.addMember")(function* (
      actorId: Option.Option<number>,
      draft: MemberDraft,
    ) {
      const actor = Option.getOrNull(actorId);
      if (draft.objectId !== undefined) yield* release(draft.objectId);
      const [row] = yield* db
        .insert(members)
        .values({
          displayName: draft.displayName,
          color: draft.color,
          role: draft.role,
          email: draft.email ?? null,
          entraObjectId: draft.objectId ?? null,
          createdBy: actor,
          updatedBy: actor,
        })
        .returning()
        .pipe(
          // Bound to an Entra user already: two first sign-ins raced, and the other one won.
          Effect.map((rows) => ({ rows, bound: false })),
          Effect.catchIf(
            (error) =>
              draft.objectId !== undefined &&
              isUniqueViolation(error, "members_entra_object_id_key"),
            () => Effect.succeed({ rows: [], bound: true }),
          ),
          Effect.flatMap(({ rows, bound }) =>
            bound
              ? db
                  .select()
                  .from(members)
                  .where(eq(members.entraObjectId, draft.objectId ?? ""))
              : Effect.succeed(rows),
          ),
          Effect.mapError((error: unknown) =>
            isUniqueViolation(error, "members_active_email")
              ? new EmailTaken({ email: draft.email ?? "" })
              : accessError("The member could not be added.")(error),
          ),
        );
      if (row === undefined) {
        return yield* Effect.fail(new UserAccessError({ message: "The member was not added." }));
      }
      return toMember(row);
    }),

    members: Effect.fn("UserAccess.members")(function* () {
      const rows = yield* db
        .select()
        .from(members)
        .orderBy(asc(members.displayName), asc(members.id))
        .pipe(Effect.mapError(accessError("The members could not be read.")));
      return rows.map(toMember);
    }),

    memberByObjectId: Effect.fn("UserAccess.memberByObjectId")(function* (objectId: string) {
      const [row] = yield* db
        .select()
        .from(members)
        .where(eq(members.entraObjectId, objectId))
        .pipe(Effect.mapError(accessError("The member could not be read.")));
      return Option.map(Option.fromUndefinedOr(row), toMember);
    }),

    updateMember: Effect.fn("UserAccess.updateMember")(function* (
      actorId: number,
      memberId: number,
      changes: MemberChanges,
    ) {
      const now = DateTime.toDateUtc(yield* DateTime.now);
      const [row] = yield* db
        .update(members)
        .set({
          ...(changes.displayName === undefined ? {} : { displayName: changes.displayName }),
          ...(changes.color === undefined ? {} : { color: changes.color }),
          ...(changes.role === undefined ? {} : { role: changes.role }),
          updatedAt: now,
          updatedBy: actorId,
        })
        .where(and(eq(members.id, memberId), eq(members.status, "active")))
        .returning()
        .pipe(Effect.mapError(accessError("The member could not be changed.")));
      return Option.map(Option.fromUndefinedOr(row), toMember);
    }),

    inviteGuest: Effect.fn("UserAccess.inviteGuest")(function* (
      actorId: number,
      memberId: number,
      email: string,
    ) {
      const [row] = yield* db
        .select()
        .from(members)
        .where(and(eq(members.id, memberId), eq(members.status, "active")))
        .pipe(Effect.mapError(accessError("The member could not be read.")));
      if (row === undefined) return Option.none();
      return Option.some(yield* invite(row.id, row.displayName, email, actorId));
    }),

    recordSignIn: Effect.fn("UserAccess.recordSignIn")(function* (
      memberId: number,
      at: DateTime.Utc,
    ) {
      yield* db
        .update(members)
        .set({ signedInAt: DateTime.toDateUtc(at) })
        .where(eq(members.id, memberId))
        .pipe(Effect.mapError(accessError("The sign-in could not be recorded.")));
    }),

    removeMember: Effect.fn("UserAccess.removeMember")(function* (
      actorId: number,
      memberId: number,
      events: "keep" | "remove",
    ) {
      const now = DateTime.toDateUtc(yield* DateTime.now);
      const removed = yield* db
        .transaction((tx) =>
          Effect.gen(function* () {
            const [before] = yield* tx.select().from(members).where(eq(members.id, memberId));
            if (before === undefined) return undefined;
            // Sign-in stops at once: the member is no longer active, and loses the email.
            const [row] = yield* tx
              .update(members)
              .set({ status: "removed", email: null, updatedAt: now, updatedBy: actorId })
              .where(eq(members.id, memberId))
              .returning();
            // Syncing stops at once too: no account keeps its credential.
            const owned = yield* tx
              .select({ id: accounts.id })
              .from(accounts)
              .where(eq(accounts.memberId, memberId));
            if (owned.length > 0) {
              const ids = owned.map((each) => each.id);
              yield* tx.delete(accountScopes).where(inArray(accountScopes.accountId, ids));
              yield* tx
                .update(accounts)
                .set({
                  status: events === "remove" ? "removing" : "disconnected",
                  secretCiphertext: null,
                  updatedAt: now,
                  updatedBy: actorId,
                })
                .where(inArray(accounts.id, ids));
            }
            return { row, invited: before.invitedAt !== null };
          }),
        )
        .pipe(Effect.mapError(accessError("The member could not be removed.")));
      if (removed?.row === undefined) return Option.none();
      // Only a guest the app invited leaves Entra; the directory never deletes a tenant member.
      const objectId = removed.row.entraObjectId;
      if (removed.invited && objectId !== null) yield* directory.remove(objectId);
      return Option.some(toMember(removed.row));
    }),
  } satisfies UserAccess["Service"];
};

/** Google's client, when all three settings are there; the app runs without it. */
const GoogleConfig = Config.all({
  clientId: Config.option(Config.String("GOOGLE_CLIENT_ID")),
  clientSecret: Config.option(Config.Redacted("GOOGLE_CLIENT_SECRET")),
  redirectUri: Config.option(Config.String("GOOGLE_REDIRECT_URI")),
}).pipe(Config.map(Option.all));

/**
 * The Entra directory, when the app's registration is configured (`ENTRA_TENANT_ID`,
 * `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, and `ENTRA_REDIRECT_URI`, whose origin invited guests
 * land on); without it, the local directory of dev and UAT.
 */
const EntraConfig = Config.all({
  tenantId: Config.option(Config.String("ENTRA_TENANT_ID")),
  clientId: Config.option(Config.String("ENTRA_CLIENT_ID")),
  clientSecret: Config.option(Config.Redacted("ENTRA_CLIENT_SECRET")),
  appUrl: Config.option(
    Config.String("ENTRA_REDIRECT_URI").pipe(Config.map((uri) => `${new URL(uri).origin}/`)),
  ),
}).pipe(Config.map((each): Option.Option<GraphDirectoryConfig> => Option.all(each)));

/** `UserAccess` in Postgres, through `DatabaseUtility`; Google, iCloud and Entra over fetch. */
export const UserAccessPostgres = ResourceAccess.layer(
  UserAccess,
  Effect.gen(function* () {
    const { drizzle: db } = yield* DatabaseUtility;
    const google = yield* GoogleConfig;
    const entra = yield* EntraConfig;
    const directory = yield* Option.match(entra, {
      onNone: () => Effect.succeed(localDirectory),
      onSome: (config) => makeGraphDirectory(config, FetchHttpClient.layer),
    });
    const key = yield* keyFromSecret(
      yield* Config.String("CREDENTIALS_KEY_ID").pipe(Config.withDefault("k1")),
      yield* Config.Redacted("CREDENTIALS_KEY"),
    ).pipe(
      Effect.mapError(
        () =>
          new UserAccessError({
            message:
              "CREDENTIALS_KEY must be a random secret of at least 32 characters, with a plain key id.",
          }),
      ),
    );
    return make(db, {
      cipher: makeCipher(key),
      google,
      directory,
      http: FetchHttpClient.layer,
    });
  }),
);
