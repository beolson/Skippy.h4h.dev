import {
  type AuthorizationRecord,
  type AuthorizeRequest,
  CredentialsRejected,
  OpenAccount,
  type ProofRecord,
  UserAccessCredentials,
  UserAccessError,
} from "@h4hkit/skippy-user-access-contract";
import { and, eq, notInArray } from "drizzle-orm";
import { DateTime, Duration, Effect, type Layer, Option, Redacted, Schema } from "effect";
import type { HttpClient } from "effect/http";
import type { Cipher } from "./crypto";
import { type GoogleOAuthConfig, makeGoogleOAuth } from "./google-oauth";
import { makeICloudLogin } from "./icloud-login";
import { appleScope, scopesFor } from "./scopes";
import { accountScopes, accounts, members } from "./schema";
import { accessError, providerIds, providerOf, toAccount } from "./shared";
import type { UserStore } from "./store";

/** What credentials need besides the store: the key, Google's client, and how to reach the web. */
export interface CredentialSettings {
  readonly cipher: Cipher;
  readonly google: Option.Option<GoogleOAuthConfig>;
  readonly http: Layer.Layer<HttpClient.HttpClient>;
}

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

/** Keeps the contract's errors raised inside a transaction; anything else is the database's. */
const keepOr =
  (message: string) =>
  (error: unknown): UserAccessError | CredentialsRejected =>
    error instanceof UserAccessError || error instanceof CredentialsRejected
      ? error
      : accessError(message)(error);

/** `UserAccessCredentials` over the module's store. The layer calls this; tests call it with fakes. */
export const makeCredentials = (store: UserStore, settings: CredentialSettings) => {
  const { db } = store;
  const { cipher } = settings;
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

  return {
    authorize: Effect.fn("UserAccessCredentials.authorize")(function* (request: AuthorizeRequest) {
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

    connect: Effect.fn("UserAccessCredentials.connect")(function* (
      memberId: number,
      proof: ProofRecord,
    ) {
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

    open: Effect.fn("UserAccessCredentials.open")(function* (accountId: number) {
      const found = yield* store
        .findAccount(accountId)
        .pipe(Effect.mapError(accessError("The account could not be read.")));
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

    disconnect: Effect.fn("UserAccessCredentials.disconnect")(function* (accountId: number) {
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
        .transaction((tx) => store.wipeCredentials(tx, [accountId], "removing", now))
        .pipe(Effect.mapError(accessError("The account could not be disconnected.")));
      return Option.map(Option.fromUndefinedOr(updated), (each) => toAccount(each, []));
    }),
  } satisfies UserAccessCredentials["Service"];
};
