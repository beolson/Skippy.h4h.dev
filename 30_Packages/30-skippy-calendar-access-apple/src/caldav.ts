import { CalendarAccessError, CredentialsRevoked } from "@h4hkit/skippy-calendar-access-contract";
import { DateTime, Effect, Redacted } from "effect";
import {
  type DAVResponse,
  fetchCalendarObjects,
  fetchHomeUrl,
  fetchPrincipalUrl,
  propfind,
  syncCollection,
} from "tsdav";

/**
 * iCloud's CalDAV server, through `tsdav`. Used by this package only. Every request goes through
 * an injectable `fetch`, so tests answer with recorded-looking WebDAV XML.
 */

export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface CalDavLogin {
  readonly login: string;
  readonly secret: Redacted.Redacted<string>;
}

/** A collection in the calendar home. */
export interface CalDavCalendar {
  readonly url: string;
  readonly displayName: string | undefined;
  /** As the server gives it: iCloud uses `#RRGGBBAA`. */
  readonly color: string | undefined;
  /** The components it supports; empty when the server doesn't say (which means all). */
  readonly components: ReadonlyArray<string>;
}

/** One calendar object resource: its href (a path) and its iCalendar text. */
export interface CalDavObject {
  readonly href: string;
  readonly data: string;
}

/** The answer to a sync-collection REPORT. */
export type SyncReport =
  | {
      readonly _tag: "changes";
      readonly token: string | undefined;
      readonly changed: ReadonlyArray<string>;
      readonly removed: ReadonlyArray<string>;
    }
  /** The server rejected the token (DAV:valid-sync-token). */
  | { readonly _tag: "invalidToken" };

export type CalDavError = CalendarAccessError | CredentialsRevoked;

export const ICLOUD = "https://caldav.icloud.com/";
const TIMEOUT = "30 seconds";

/** Thrown by the guarded fetch when iCloud refuses the login, so tsdav's promise rejects with it. */
class LoginRejected extends Error {
  constructor(readonly status: number) {
    super(`CalDAV answered ${status}`);
  }
}

const isSyncTokenError = (body: string) => body.includes("valid-sync-token");

/**
 * 401 and 403 mean the Apple ID or app-specific password no longer works, except a 403 that is
 * RFC 6578's invalid sync token, which goes back to the caller.
 */
const guard =
  (fetch: Fetch): Fetch =>
  async (input, init) => {
    const response = await fetch(input, init);
    if (response.status === 401) throw new LoginRejected(401);
    if (response.status === 403 && !isSyncTokenError(await response.clone().text())) {
      throw new LoginRejected(403);
    }
    return response;
  };

const authorization = ({ login, secret }: CalDavLogin) =>
  `Basic ${Buffer.from(`${login}:${Redacted.value(secret)}`, "utf8").toString("base64")}`;

/** The text of a WebDAV property, whatever shape xml-js gave it. */
const text = (value: unknown): string | undefined => {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record["_cdata"] === "string") return record["_cdata"];
    if (typeof record["_text"] === "string") return record["_text"];
  }
  return undefined;
};

const names = (comp: unknown): ReadonlyArray<string> =>
  (Array.isArray(comp) ? comp : comp === undefined ? [] : [comp]).flatMap((c: unknown) => {
    const name = (c as { _attributes?: { name?: unknown } } | null)?._attributes?.name;
    return typeof name === "string" ? [name.toUpperCase()] : [];
  });

/** The path of an href, so ids are the same whether a report or a query named the resource. */
export const hrefPath = (href: string, base: string) => new URL(href, base).pathname;

const iso = (time: DateTime.Utc) => new Date(DateTime.toEpochMillis(time)).toISOString();

interface Options {
  readonly headers: Record<string, string>;
  readonly fetchOptions: RequestInit;
  readonly fetch: Fetch;
}

export interface CalDav {
  /** The collections in the account's calendar home. */
  calendars(login: CalDavLogin): Effect.Effect<ReadonlyArray<CalDavCalendar>, CalDavError>;
  /** The calendar's current sync token (DAV:sync-token). */
  syncToken(
    login: CalDavLogin,
    calendarUrl: string,
  ): Effect.Effect<string | undefined, CalDavError>;
  /** A sync-collection REPORT from a token. */
  sync(
    login: CalDavLogin,
    calendarUrl: string,
    token: string,
  ): Effect.Effect<SyncReport, CalDavError>;
  /** A calendar-query of the window, with each object expanded into its occurrences. */
  query(
    login: CalDavLogin,
    calendarUrl: string,
    from: DateTime.Utc,
    to: DateTime.Utc,
  ): Effect.Effect<ReadonlyArray<CalDavObject>, CalDavError>;
  /** A calendar-multiget of the hrefs, each expanded into its occurrences in the window. */
  multiget(
    login: CalDavLogin,
    calendarUrl: string,
    hrefs: ReadonlyArray<string>,
    from: DateTime.Utc,
    to: DateTime.Utc,
  ): Effect.Effect<ReadonlyArray<CalDavObject>, CalDavError>;
}

/** The CalDAV client over a `fetch`: the global one in production, a fake in tests. */
export const makeCalDav = (fetch: Fetch = globalThis.fetch): CalDav => {
  const guarded = guard(fetch);

  const request = <A>(
    name: string,
    login: CalDavLogin,
    run: (options: Options) => Promise<A>,
  ): Effect.Effect<A, CalDavError> =>
    Effect.tryPromise({
      try: (signal) =>
        run({
          headers: { authorization: authorization(login) },
          fetchOptions: { signal },
          fetch: guarded,
        }),
      catch: (cause): CalDavError =>
        cause instanceof LoginRejected
          ? new CredentialsRevoked({
              message: "iCloud no longer accepts this Apple ID and app-specific password.",
            })
          : new CalendarAccessError({ message: `iCloud CalDAV ${name} failed.`, cause }),
    }).pipe(
      Effect.timeoutOrElse({
        duration: TIMEOUT,
        orElse: () =>
          Effect.fail(new CalendarAccessError({ message: `iCloud CalDAV ${name} timed out.` })),
      }),
      Effect.withSpan(`CalDav.${name}`),
    );

  /** The request as a whole failed: tsdav hands back the raw body instead of a multistatus. */
  const failed = (name: string, responses: ReadonlyArray<DAVResponse>) =>
    responses.length === 0 || responses.some((r) => r.raw?.multistatus === undefined)
      ? new Error(`${name}: ${responses[0]?.status} ${responses[0]?.statusText}`)
      : undefined;

  return {
    calendars: (login) =>
      request("calendars", login, async (options) => {
        const account = { accountType: "caldav" as const, serverUrl: ICLOUD, rootUrl: ICLOUD };
        const principalUrl = await fetchPrincipalUrl({ account, ...options });
        const homeUrl = await fetchHomeUrl({ account: { ...account, principalUrl }, ...options });
        const responses = await propfind({
          url: homeUrl,
          depth: "1",
          props: {
            "d:displayname": {},
            "d:resourcetype": {},
            "ca:calendar-color": {},
            "c:supported-calendar-component-set": {},
          },
          ...options,
        });
        const error = failed("PROPFIND calendar home", responses);
        if (error) throw error;
        return responses.flatMap((r): ReadonlyArray<CalDavCalendar> => {
          if (!r.ok || r.href === undefined) return [];
          if (!Object.keys(r.props?.["resourcetype"] ?? {}).includes("calendar")) return [];
          return [
            {
              url: new URL(r.href, homeUrl).href,
              displayName: text(r.props?.["displayname"]),
              color: text(r.props?.["calendarColor"]),
              components: names(r.props?.["supportedCalendarComponentSet"]?.comp),
            },
          ];
        });
      }),

    syncToken: (login, calendarUrl) =>
      request("syncToken", login, async (options) => {
        const responses = await propfind({
          url: calendarUrl,
          depth: "0",
          props: { "d:sync-token": {} },
          ...options,
        });
        const error = failed("PROPFIND sync-token", responses);
        if (error) throw error;
        return text(responses[0]?.props?.["syncToken"]);
      }),

    sync: (login, calendarUrl, token) =>
      request("sync", login, async (options): Promise<SyncReport> => {
        const responses = await syncCollection({
          url: calendarUrl,
          props: { "d:getetag": {} },
          syncLevel: 1,
          syncToken: token,
          ...options,
        });
        const first = responses[0];
        if (
          first !== undefined &&
          (first.status === 403 || first.status === 409) &&
          typeof first.raw === "string" &&
          isSyncTokenError(first.raw)
        ) {
          return { _tag: "invalidToken" };
        }
        const error = failed("REPORT sync-collection", responses);
        if (error) throw error;
        const collection = hrefPath(calendarUrl, calendarUrl);
        const changed: Array<string> = [];
        const removed: Array<string> = [];
        for (const r of responses) {
          if (r.href === undefined) continue;
          const href = hrefPath(r.href, calendarUrl);
          if (href === collection) continue;
          if (r.status === 404) removed.push(href);
          else if (r.ok) changed.push(href);
        }
        return {
          _tag: "changes",
          token: text(first?.raw?.multistatus?.syncToken),
          changed,
          removed,
        };
      }),

    query: (login, calendarUrl, from, to) =>
      request("query", login, async (options) => {
        const objects = await fetchCalendarObjects({
          calendar: { url: calendarUrl },
          timeRange: { start: iso(from), end: iso(to) },
          expand: true,
          urlFilter: (url) => hrefPath(url, calendarUrl) !== hrefPath(calendarUrl, calendarUrl),
          ...options,
        });
        return objects.map((o) => ({ href: hrefPath(o.url, calendarUrl), data: String(o.data) }));
      }),

    multiget: (login, calendarUrl, hrefs, from, to) =>
      request("multiget", login, async (options) => {
        const objects = await fetchCalendarObjects({
          calendar: { url: calendarUrl },
          objectUrls: [...hrefs],
          timeRange: { start: iso(from), end: iso(to) },
          expand: true,
          urlFilter: () => true,
          ...options,
        });
        return objects.map((o) => ({ href: hrefPath(o.url, calendarUrl), data: String(o.data) }));
      }),
  };
};
