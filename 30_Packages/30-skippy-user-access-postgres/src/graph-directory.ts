import { DirectoryRejected } from "@h4hkit/skippy-user-access-contract";
import { Clock, Effect, type Layer, Redacted, Ref, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";

/** The app's registration in the Entra tenant, with the Graph permissions it was granted. */
export interface GraphDirectoryConfig {
  readonly tenantId: string;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly appUrl: string; // where an invited guest lands after accepting
}

/**
 * The Entra directory, as UserAccess needs it: invite a guest, and remove one. Members who sign in
 * are Entra users; an invited one is a B2B guest.
 */
export interface Directory {
  /** Invites `email` as a guest (Entra emails the invitation); the user's object id. */
  readonly invite: (email: string, displayName: string) => Effect.Effect<string, DirectoryRejected>;
  /** Deletes the user, if it is a guest; never a member of the tenant. Safe to repeat. */
  readonly remove: (objectId: string) => Effect.Effect<void, DirectoryRejected>;
}

/** Without Graph (dev and UAT): the object id is `dev:<email>`, as the web app's dev sign-in makes. */
export const localDirectory: Directory = {
  invite: (email) => Effect.succeed(`dev:${email.trim().toLowerCase()}`),
  remove: () => Effect.void,
};

export const graphBase = "https://graph.microsoft.com/v1.0";
export const tokenEndpoint = (tenantId: string) =>
  `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;

const TokenResponse = Schema.Struct({ access_token: Schema.String, expires_in: Schema.Number });
const Invitation = Schema.Struct({ invitedUser: Schema.Struct({ id: Schema.String }) });
const User = Schema.Struct({ userType: Schema.NullOr(Schema.String) });
const GraphError = Schema.Struct({ error: Schema.Struct({ message: Schema.String }) });

const rejected = (message: string) => (cause?: unknown) =>
  new DirectoryRejected({ message, ...(cause === undefined ? {} : { cause }) });

/** Reserved test and example domains (RFC 2606, RFC 6761), which no real mailbox has. */
export const isReservedEmail = (email: string) =>
  /@(?:[^@]+\.)?(?:test|example|invalid|localhost)$|@(?:[^@]+\.)?example\.(?:com|net|org)$/i.test(
    email.trim(),
  );

/** Microsoft Graph with an app-only token (client credentials), over the given HttpClient. */
export const makeGraphDirectory = (
  config: GraphDirectoryConfig,
  http: Layer.Layer<HttpClient.HttpClient>,
): Effect.Effect<Directory> =>
  Effect.gen(function* () {
    // The token, until a minute before it expires.
    const cached = yield* Ref.make<{ readonly token: string; readonly until: number } | undefined>(
      undefined,
    );
    const unreachable = rejected("Entra could not be reached. Try again later.");

    const token = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const current = yield* Ref.get(cached);
      if (current !== undefined && current.until > now) return current.token;
      const client = yield* HttpClient.HttpClient;
      const response = yield* client
        .execute(
          HttpClientRequest.post(tokenEndpoint(config.tenantId)).pipe(
            HttpClientRequest.acceptJson,
            HttpClientRequest.bodyUrlParams({
              grant_type: "client_credentials",
              client_id: config.clientId,
              client_secret: Redacted.value(config.clientSecret),
              scope: "https://graph.microsoft.com/.default",
            }),
          ),
        )
        .pipe(Effect.mapError(unreachable));
      const body = yield* response.json.pipe(Effect.mapError(unreachable));
      if (response.status !== 200) {
        return yield* Effect.fail(
          rejected("Skippy could not sign in to Entra: check its client id and secret.")(body),
        );
      }
      const decoded = yield* Schema.decodeUnknownEffect(TokenResponse)(body).pipe(
        Effect.mapError(unreachable),
      );
      yield* Ref.set(cached, {
        token: decoded.access_token,
        until: now + (decoded.expires_in - 60) * 1000,
      });
      return decoded.access_token;
    });

    /** Sends a Graph request; the status and the JSON body, if any. */
    const graph = (request: HttpClientRequest.HttpClientRequest) =>
      Effect.gen(function* () {
        const client = yield* HttpClient.HttpClient;
        const bearer = yield* token;
        const response = yield* client
          .execute(
            request.pipe(HttpClientRequest.acceptJson, HttpClientRequest.bearerToken(bearer)),
          )
          .pipe(Effect.mapError(unreachable));
        const body =
          response.status === 204
            ? undefined
            : yield* response.json.pipe(Effect.orElseSucceed(() => undefined));
        return { status: response.status, body };
      });

    /** Graph's error message, which can be shown to a manager. */
    const graphFailure = (what: string, body: unknown) => {
      const error = Schema.decodeUnknownOption(GraphError)(body);
      const detail = error._tag === "Some" ? ` ${error.value.error.message}` : "";
      return rejected(`${what}${detail}`)(body);
    };

    return {
      invite: (email, displayName) =>
        Effect.gen(function* () {
          // Test addresses never reach the tenant: nobody can receive them, and a test run
          // configured with Entra by mistake would fill it with guests.
          if (isReservedEmail(email)) {
            return yield* new DirectoryRejected({
              message: `${email} is a reserved test address; Entra isn't asked to invite it.`,
            });
          }
          const { status, body } = yield* graph(
            HttpClientRequest.post(`${graphBase}/invitations`).pipe(
              HttpClientRequest.bodyJsonUnsafe({
                invitedUserEmailAddress: email,
                invitedUserDisplayName: displayName,
                inviteRedirectUrl: config.appUrl,
                sendInvitationMessage: true,
              }),
            ),
          );
          if (status !== 201 && status !== 200) {
            return yield* Effect.fail(graphFailure("Entra didn't accept the invitation.", body));
          }
          const invitation = yield* Schema.decodeUnknownEffect(Invitation)(body).pipe(
            Effect.mapError(rejected("Entra's answer to the invitation wasn't understood.")),
          );
          return invitation.invitedUser.id;
        }).pipe(Effect.provide(http)),

      remove: (objectId) =>
        Effect.gen(function* () {
          const id = encodeURIComponent(objectId);
          const found = yield* graph(
            HttpClientRequest.get(`${graphBase}/users/${id}?$select=userType`),
          );
          if (found.status === 404) return; // already gone
          if (found.status !== 200) {
            return yield* Effect.fail(
              graphFailure("Entra couldn't look up the guest.", found.body),
            );
          }
          const user = yield* Schema.decodeUnknownEffect(User)(found.body).pipe(
            Effect.mapError(rejected("Entra's answer about the guest wasn't understood.")),
          );
          // Only guests: a member of the tenant (its own people) is never deleted from here.
          if (user.userType !== "Guest") {
            yield* Effect.logInfo("Not deleting a tenant member from Entra.", { objectId });
            return;
          }
          const deleted = yield* graph(HttpClientRequest.delete(`${graphBase}/users/${id}`));
          if (deleted.status !== 204 && deleted.status !== 404) {
            return yield* Effect.fail(
              graphFailure("Entra couldn't delete the guest.", deleted.body),
            );
          }
        }).pipe(Effect.provide(http)),
    } satisfies Directory;
  });
