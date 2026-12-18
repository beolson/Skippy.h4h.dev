import "@tanstack/react-start/server-only";
import { makeOidc, makeSealer, type Oidc } from "@h4hkit/auth";
import { Identity } from "@h4hkit/skippy-account-manager-contract";
import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";

/**
 * Sign-in: Entra (the hero4hire tenant, single-tenant app) through the OIDC code flow with PKCE,
 * and a sealed session cookie. Tokens never leave the server, and aren't kept: once the ID token
 * is validated, the session holds only the member's id and Entra object id. App wiring, so it
 * reads its settings from the environment the apphost sets.
 */

const env = (name: string) => {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
};

/** The app registration, when the apphost was given one; without it only dev sign-in works. */
const entra = (() => {
  const tenantId = env("ENTRA_TENANT_ID");
  const clientId = env("ENTRA_CLIENT_ID");
  const clientSecret = env("ENTRA_CLIENT_SECRET");
  const redirectUri = env("ENTRA_REDIRECT_URI");
  return tenantId && clientId && clientSecret && redirectUri
    ? { tenantId, clientId, clientSecret, redirectUri }
    : undefined;
})();

/** Sign-in without Entra, for `just dev` and UAT. Never in a production build. */
export const devSignInEnabled = import.meta.env.DEV && env("AUTH_DEV_LOGIN") === "true";

export const signInOptions = () => ({ entra: entra !== undefined, dev: devSignInEnabled });

const sessionKey = env("SESSION_KEY");
const sealers = (() => {
  if (!sessionKey) return undefined;
  return { session: makeSealer(sessionKey, "session"), pending: makeSealer(sessionKey, "sign-in") };
})();
const sealersOrThrow = () => {
  if (!sealers) throw new Error("SESSION_KEY isn't set: the apphost generates it.");
  return sealers;
};

const sessionCookie = "skippy-session";
const pendingCookie = "skippy-sign-in";
const sessionLifetime = 60 * 60 * 24 * 30; // 30 days
const pendingLifetime = 60 * 10; // 10 minutes to finish signing in

const cookieOptions = (secure: boolean, maxAge: number) =>
  ({ path: "/", httpOnly: true, secure, sameSite: "lax", maxAge }) as const;

/** Whether the request came over https, so cookies can be marked Secure. */
const isSecure = (request: Request) =>
  new URL(request.url).protocol === "https:" ||
  request.headers.get("x-forwarded-proto") === "https";

let oidc: Promise<Oidc> | undefined;
/** Entra's client, made once: its metadata is fetched on first use. */
const entraClient = () => {
  if (!entra) throw new Error("Entra isn't configured: see 10_Docs/features/sign-in/README.md.");
  oidc ??= makeOidc({
    issuer: `https://login.microsoftonline.com/${entra.tenantId}/v2.0`,
    clientId: entra.clientId,
    clientSecret: entra.clientSecret,
    redirectUri: entra.redirectUri,
    scopes: ["profile", "email"],
    requireClaims: { tid: entra.tenantId },
  }).catch((error: unknown) => {
    oidc = undefined; // try again next time
    throw error;
  });
  return oidc;
};

/** A path on this site to return to after signing in; anything else is home. */
export const safeReturnTo = (value: unknown) =>
  typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : "/";

// Session ----------------------------------------------------------------------------------------

export interface Session {
  readonly memberId: number;
  readonly objectId: string;
}

/** The session in this request's cookie, if it is one this server sealed and it hasn't expired. */
export const readSession = async (): Promise<Session | undefined> => {
  if (!sealers) return undefined;
  const payload = await sealers.session.unseal(getCookie(sessionCookie));
  return typeof payload?.["memberId"] === "number" && typeof payload["objectId"] === "string"
    ? { memberId: payload["memberId"], objectId: payload["objectId"] }
    : undefined;
};

export const startSession = async (request: Request, session: Session) => {
  const sealed = await sealersOrThrow().session.seal({ ...session }, sessionLifetime);
  setCookie(sessionCookie, sealed, cookieOptions(isSecure(request), sessionLifetime));
};

export const endSession = () => deleteCookie(sessionCookie, { path: "/" });

// Entra ------------------------------------------------------------------------------------------

/** Starts signing in: remembers what the callback must check, and where Entra is. */
export const beginEntraSignIn = async (request: Request, returnTo: string) => {
  const { url, pending } = await (await entraClient()).begin({ prompt: "select_account" });
  const sealed = await sealersOrThrow().pending.seal({ ...pending, returnTo }, pendingLifetime);
  setCookie(pendingCookie, sealed, cookieOptions(isSecure(request), pendingLifetime));
  return url;
};

/**
 * Finishes signing in at the callback: who Entra says signed in, and where to go next. Throws when
 * the callback doesn't check out (a forged or stale state, a bad token, another tenant).
 */
export const finishEntraSignIn = async (request: Request) => {
  const pending = await sealersOrThrow().pending.unseal(getCookie(pendingCookie));
  deleteCookie(pendingCookie, { path: "/" });
  if (!pending || !entra) throw new Error("No sign-in was started, or it took too long.");
  // The callback as registered, with what Entra sent: behind a proxy the request's own URL may
  // name another host.
  const callback = new URL(entra.redirectUri);
  callback.search = new URL(request.url).search;
  const claims = await (
    await entraClient()
  ).finish(callback, {
    state: String(pending["state"]),
    nonce: String(pending["nonce"]),
    codeVerifier: String(pending["codeVerifier"]),
  });
  const objectId = claims["oid"];
  if (typeof objectId !== "string") throw new Error("Entra's ID token has no oid.");
  const email = [claims["email"], claims["preferred_username"]].find(
    (each): each is string => typeof each === "string" && each.includes("@"),
  );
  const name = typeof claims["name"] === "string" ? claims["name"] : undefined;
  return {
    identity: new Identity({
      objectId,
      ...(email === undefined ? {} : { email }),
      ...(name === undefined ? {} : { name }),
    }),
    returnTo: safeReturnTo(pending["returnTo"]),
  };
};

/** Entra's sign-out page, which comes back to `returnTo`; none without Entra. */
export const entraSignOutUrl = async (returnTo: string) =>
  entra ? (await entraClient()).endSessionUrl(returnTo)?.toString() : undefined;

/** Dev sign-in's identity: the object id the local directory gives an invited email. */
export const devIdentity = (email: string) => {
  const normalized = email.trim().toLowerCase();
  return new Identity({ objectId: `dev:${normalized}`, email: normalized });
};
