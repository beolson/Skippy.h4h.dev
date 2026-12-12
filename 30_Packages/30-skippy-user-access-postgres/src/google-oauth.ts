import { CredentialsRejected } from "@h4hkit/skippy-user-access-contract";
import { Effect, type Layer, Option, Redacted, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";

/** The app's OAuth client at Google. */
export interface GoogleOAuthConfig {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly redirectUri: string; // the web app's callback
}

/** What redeeming a code brings back. */
export interface GoogleGrant {
  readonly refreshToken: Option.Option<Redacted.Redacted<string>>; // absent when Google sends none
  readonly scopes: ReadonlyArray<string>; // everything granted, earlier grants included
  readonly email: string;
}

export const consentEndpoint = "https://accounts.google.com/o/oauth2/v2/auth";
export const tokenEndpoint = "https://oauth2.googleapis.com/token";
export const revokeEndpoint = "https://oauth2.googleapis.com/revoke";

/** Asked for beside the calendar scopes, so the token response carries the account's email. */
const identityScopes = ["openid", "email"];

const TokenResponse = Schema.Struct({
  refresh_token: Schema.optionalKey(Schema.String),
  scope: Schema.String,
  id_token: Schema.String,
});

const TokenError = Schema.Struct({ error: Schema.String });

/** The id_token's payload. It comes straight from Google over TLS, so its signature isn't checked. */
const IdTokenPayload = Schema.fromJsonString(Schema.Struct({ email: Schema.String }));

const rejected = (reason: CredentialsRejected["reason"], message: string) =>
  new CredentialsRejected({ reason, message });

const unavailable = () =>
  rejected("provider-unavailable", "Google could not be reached. Try again later.");

/** Google's OAuth endpoints, over the given HttpClient. */
export const makeGoogleOAuth = (
  config: GoogleOAuthConfig,
  http: Layer.Layer<HttpClient.HttpClient>,
) => ({
  /** Where the member grants access: Google's consent page. */
  consentUrl: (options: {
    readonly scopes: ReadonlyArray<string>;
    readonly state: string;
    readonly loginHint?: string | undefined;
  }): string => {
    const url = new URL(consentEndpoint);
    const params = {
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      scope: [...options.scopes, ...identityScopes].join(" "),
      access_type: "offline", // so a refresh token comes back…
      prompt: "consent", // …every time, not only on the first grant
      include_granted_scopes: "true",
      state: options.state,
      ...(options.loginHint === undefined ? {} : { login_hint: options.loginHint }),
    };
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    return url.toString();
  },

  /** Redeems the code the consent page sent back for a refresh token, the scopes and the email. */
  redeem: (code: string): Effect.Effect<GoogleGrant, CredentialsRejected> =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const response = yield* client
        .execute(
          HttpClientRequest.post(tokenEndpoint).pipe(
            HttpClientRequest.acceptJson,
            HttpClientRequest.bodyUrlParams({
              grant_type: "authorization_code",
              code,
              client_id: config.clientId,
              client_secret: Redacted.value(config.clientSecret),
              redirect_uri: config.redirectUri,
            }),
          ),
        )
        .pipe(Effect.mapError(unavailable));
      const body = yield* response.json.pipe(Effect.mapError(unavailable));
      if (response.status !== 200) {
        const error = Schema.decodeUnknownOption(TokenError)(body);
        return yield* Option.isSome(error) && error.value.error === "invalid_grant"
          ? Effect.fail(rejected("bad-credentials", "Google turned the code down. Try again."))
          : Effect.fail(unavailable());
      }
      const token = yield* Schema.decodeUnknownEffect(TokenResponse)(body).pipe(
        Effect.mapError(unavailable),
      );
      const payload = token.id_token.split(".")[1] ?? "";
      const { email } = yield* Schema.decodeUnknownEffect(IdTokenPayload)(
        Buffer.from(payload, "base64url").toString("utf8"),
      ).pipe(Effect.mapError(unavailable));
      return {
        refreshToken: Option.map(Option.fromUndefinedOr(token.refresh_token), Redacted.make),
        scopes: token.scope.split(" ").filter((scope) => scope !== ""),
        email,
      };
    }).pipe(Effect.provide(http)),

  /** Revokes a refresh token; whether Google confirmed it. The token goes in the body, never a URL. */
  revoke: (token: Redacted.Redacted<string>): Effect.Effect<boolean> =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const response = yield* client.execute(
        HttpClientRequest.post(revokeEndpoint).pipe(
          HttpClientRequest.bodyUrlParams({ token: Redacted.value(token) }),
        ),
      );
      return response.status === 200;
    }).pipe(
      Effect.orElseSucceed(() => false),
      Effect.provide(http),
    ),
});

export type GoogleOAuth = ReturnType<typeof makeGoogleOAuth>;
