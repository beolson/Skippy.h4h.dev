import { CredentialsRejected } from "@h4hkit/skippy-user-access-contract";
import { Effect, type Layer, type Redacted } from "effect";
import { HttpClient, HttpClientRequest, type HttpMethod } from "effect/http";

export const caldavEndpoint = "https://caldav.icloud.com/";

/** Asks only for the account's principal, so the check reads no calendar. */
const principalQuery = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>`;

/** iCloud's CalDAV server, over the given HttpClient. */
export const makeICloudLogin = (http: Layer.Layer<HttpClient.HttpClient>) => ({
  /** Proves an Apple ID and app-specific password with one authenticated PROPFIND. */
  check: (
    appleId: string,
    appPassword: Redacted.Redacted<string>,
  ): Effect.Effect<void, CredentialsRejected> =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const request = HttpClientRequest.make(
        // PROPFIND is WebDAV's, not in Effect's list of methods; fetch sends it as given.
        "PROPFIND" as HttpMethod.HttpMethod,
      )(caldavEndpoint).pipe(
        HttpClientRequest.basicAuth(appleId, appPassword),
        HttpClientRequest.setHeader("Depth", "0"),
        HttpClientRequest.bodyText(principalQuery, "application/xml; charset=utf-8"),
      );
      const response = yield* client.execute(request).pipe(
        Effect.mapError(
          () =>
            new CredentialsRejected({
              reason: "provider-unavailable",
              message: "iCloud could not be reached. Try again later.",
            }),
        ),
      );
      if (response.status === 207) return;
      return yield* Effect.fail(
        response.status === 401 || response.status === 403
          ? new CredentialsRejected({
              reason: "bad-credentials",
              message: "iCloud turned down the Apple ID or app-specific password.",
            })
          : new CredentialsRejected({
              reason: "provider-unavailable",
              message: "iCloud could not check the login. Try again later.",
            }),
      );
    }).pipe(Effect.provide(http)),
});

export type ICloudLogin = ReturnType<typeof makeICloudLogin>;
