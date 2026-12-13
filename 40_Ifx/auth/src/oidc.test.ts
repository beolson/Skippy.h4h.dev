import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, test } from "vite-plus/test";
import { makeOidc, type OidcSettings } from "./oidc";

const issuer = "http://idp.test/tenant-1/v2.0";
const settings: Omit<OidcSettings, "fetch"> = {
  issuer,
  clientId: "client-1",
  clientSecret: "shh",
  redirectUri: "http://app.test/auth/callback",
  scopes: ["profile", "email"],
  requireClaims: { tid: "tenant-1" },
};

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
beforeAll(async () => {
  keys = await generateKeyPair("RS256");
});

/** A fake provider: discovery, keys, and a token endpoint that signs `claims` with the nonce. */
const provider = (claims: Record<string, unknown>) => {
  const tokenRequests: Array<URLSearchParams> = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    if (url.pathname.endsWith("/.well-known/openid-configuration")) {
      return json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/keys`,
        end_session_endpoint: `${issuer}/logout`,
        id_token_signing_alg_values_supported: ["RS256"],
      });
    }
    if (url.pathname.endsWith("/keys")) {
      return json({ keys: [{ ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256" }] });
    }
    const body =
      init?.body instanceof URLSearchParams
        ? init.body
        : new URLSearchParams(typeof init?.body === "string" ? init.body : "");
    tokenRequests.push(body);
    const idToken = await new SignJWT({ ...claims, nonce: pendingNonce })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(issuer)
      .setAudience("client-1")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(keys.privateKey);
    return json({ access_token: "at", token_type: "Bearer", expires_in: 300, id_token: idToken });
  };
  return { fetch: fetch as OidcSettings["fetch"] & {}, tokenRequests };
};

let pendingNonce = "";

describe("makeOidc", () => {
  test("begin: the authorization URL carries PKCE, state and nonce", async () => {
    const oidc = await makeOidc({ ...settings, fetch: provider({}).fetch });
    const { url, pending } = await oidc.begin({ prompt: "select_account" });
    const params = Object.fromEntries(url.searchParams);
    expect(url.origin + url.pathname).toBe(`${issuer}/authorize`);
    expect(params).toMatchObject({
      client_id: "client-1",
      redirect_uri: "http://app.test/auth/callback",
      response_type: "code",
      scope: "openid profile email",
      state: pending.state,
      nonce: pending.nonce,
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    expect(params["code_challenge"]).toMatch(/^[\w-]{43}$/);
    expect(params["code_challenge"]).not.toBe(pending.codeVerifier);
  });

  test("finish: redeems the code with the verifier and returns the validated claims", async () => {
    const idp = provider({ sub: "s1", oid: "oid-1", tid: "tenant-1", email: "a@example.com" });
    const oidc = await makeOidc({ ...settings, fetch: idp.fetch });
    const { pending } = await oidc.begin();
    pendingNonce = pending.nonce;
    const claims = await oidc.finish(
      new URL(`http://app.test/auth/callback?code=c1&state=${pending.state}`),
      pending,
    );
    expect(claims).toMatchObject({ sub: "s1", oid: "oid-1", email: "a@example.com" });
    expect(idp.tokenRequests[0]?.get("code_verifier")).toBe(pending.codeVerifier);
    expect(idp.tokenRequests[0]?.get("client_secret")).toBe("shh");
    expect(oidc.endSessionUrl("http://app.test/")?.toString()).toContain(
      "post_logout_redirect_uri=http%3A%2F%2Fapp.test%2F",
    );
  });

  test("finish refuses a wrong state, a wrong nonce and another tenant", async () => {
    const idp = provider({ sub: "s1", tid: "tenant-1" });
    const oidc = await makeOidc({ ...settings, fetch: idp.fetch });
    const { pending } = await oidc.begin();
    pendingNonce = pending.nonce;
    await expect(
      oidc.finish(new URL("http://app.test/auth/callback?code=c1&state=forged"), pending),
    ).rejects.toThrow("The sign-in callback failed.");

    pendingNonce = "another";
    await expect(
      oidc.finish(new URL(`http://app.test/auth/callback?code=c1&state=${pending.state}`), pending),
    ).rejects.toThrow("The sign-in callback failed.");

    const other = await makeOidc({ ...settings, fetch: provider({ sub: "s1", tid: "t2" }).fetch });
    const second = await other.begin();
    pendingNonce = second.pending.nonce;
    await expect(
      other.finish(
        new URL(`http://app.test/auth/callback?code=c1&state=${second.pending.state}`),
        second.pending,
      ),
    ).rejects.toThrow("tid");
  });
});
