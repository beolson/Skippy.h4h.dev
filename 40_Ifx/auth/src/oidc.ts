import * as client from "openid-client";

/** An OIDC provider and this app's confidential client at it. */
export interface OidcSettings {
  /** The issuer, whose `/.well-known/openid-configuration` describes it. */
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  /** Where the provider sends the browser back, exactly as registered. */
  readonly redirectUri: string;
  /** Asked for beside `openid`. */
  readonly scopes?: ReadonlyArray<string>;
  /** Claims the ID token must carry with exactly these values, such as Entra's tenant id (`tid`). */
  readonly requireClaims?: Readonly<Record<string, string>>;
  /** For tests: how requests reach the provider. */
  readonly fetch?: client.CustomFetch;
}

/** What the callback must check, kept between `begin` and `finish` (in a sealed cookie). */
export interface PendingSignIn {
  readonly state: string;
  readonly nonce: string;
  readonly codeVerifier: string;
}

/** The validated ID token's claims. */
export type Claims = Readonly<Record<string, unknown>> & { readonly sub: string };

/** The callback failed its checks, or the provider refused. Nothing in it is safe to show. */
export class SignInFailed extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "SignInFailed";
  }
}

export interface Oidc {
  /** Where to send the browser to sign in, and what its callback must check. */
  readonly begin: (options?: {
    readonly prompt?: string;
    readonly loginHint?: string;
  }) => Promise<{ readonly url: URL; readonly pending: PendingSignIn }>;
  /**
   * Redeems the callback's code (with PKCE), and validates the ID token: signature, issuer,
   * audience, expiry, nonce, and the required claims. Tokens are dropped: only the claims come
   * back.
   */
  readonly finish: (callbackUrl: URL, pending: PendingSignIn) => Promise<Claims>;
  /** The provider's sign-out page, which comes back to `postLogoutRedirectUri`. */
  readonly endSessionUrl: (postLogoutRedirectUri: string) => URL | undefined;
}

/**
 * The authorization code flow with PKCE, as a confidential client, through `openid-client`. The
 * provider's metadata is fetched once, when this is made.
 */
export const makeOidc = async (settings: OidcSettings): Promise<Oidc> => {
  const options: client.DiscoveryRequestOptions = settings.fetch
    ? {
        [client.customFetch]: settings.fetch,
        // A fake provider in tests is plain http.
        execute: [client.allowInsecureRequests],
      }
    : {};
  const config = await client.discovery(
    new URL(settings.issuer),
    settings.clientId,
    { redirect_uris: [settings.redirectUri], response_types: ["code"] },
    client.ClientSecretPost(settings.clientSecret),
    options,
  );
  if (settings.fetch) config[client.customFetch] = settings.fetch;
  const scope = ["openid", ...(settings.scopes ?? [])].join(" ");

  return {
    begin: async (options = {}) => {
      const pending = {
        state: client.randomState(),
        nonce: client.randomNonce(),
        codeVerifier: client.randomPKCECodeVerifier(),
      };
      const url = client.buildAuthorizationUrl(config, {
        redirect_uri: settings.redirectUri,
        response_type: "code",
        response_mode: "query",
        scope,
        state: pending.state,
        nonce: pending.nonce,
        code_challenge: await client.calculatePKCECodeChallenge(pending.codeVerifier),
        code_challenge_method: "S256",
        ...(options.prompt === undefined ? {} : { prompt: options.prompt }),
        ...(options.loginHint === undefined ? {} : { login_hint: options.loginHint }),
      });
      return { url, pending };
    },

    finish: async (callbackUrl, pending) => {
      let claims: Claims | undefined;
      try {
        const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
          expectedState: pending.state,
          expectedNonce: pending.nonce,
          pkceCodeVerifier: pending.codeVerifier,
          idTokenExpected: true,
        });
        claims = tokens.claims() as Claims | undefined;
      } catch (cause) {
        throw new SignInFailed("The sign-in callback failed.", { cause });
      }
      if (claims === undefined) throw new SignInFailed("The provider sent no ID token.");
      for (const [name, value] of Object.entries(settings.requireClaims ?? {})) {
        if (claims[name] !== value) {
          throw new SignInFailed(`The ID token's ${name} isn't the one required.`);
        }
      }
      return claims;
    },

    endSessionUrl: (postLogoutRedirectUri) =>
      config.serverMetadata().end_session_endpoint === undefined
        ? undefined
        : client.buildEndSessionUrl(config, { post_logout_redirect_uri: postLogoutRedirectUri }),
  };
};
