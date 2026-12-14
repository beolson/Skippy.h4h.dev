import type { CalendarAccessProviderBase } from "@h4hkit/skippy-calendar-access-postgres";
import { DateTime, Effect, Layer, Redacted } from "effect";
import { HttpClient, type HttpClientRequest, HttpClientResponse } from "effect/http";
import { describe, expect, test } from "vite-plus/test";
import { GoogleCalendarForTest } from "./calendar-access-google";

type Reply = { readonly status: number; readonly body: unknown };

interface Seen {
  readonly method: string;
  readonly url: URL;
  readonly form: URLSearchParams | undefined;
  readonly authorization: string | undefined;
}

/** A fake Google: `route` answers each request; every request is recorded in `seen`. */
const fakeGoogle = (route: (request: Seen) => Reply) => {
  const seen: Array<Seen> = [];
  const client = HttpClient.make((request: HttpClientRequest.HttpClientRequest, url: URL) => {
    const body = request.body;
    const form =
      body._tag === "Uint8Array"
        ? new URLSearchParams(new TextDecoder().decode(body.body))
        : undefined;
    const entry: Seen = {
      method: request.method,
      url,
      form,
      authorization: request.headers["authorization"],
    };
    seen.push(entry);
    const reply = route(entry);
    return Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        new Response(typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body), {
          status: reply.status,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
  });
  return { seen, layer: Layer.succeed(HttpClient.HttpClient, client) };
};

const token: Reply = {
  status: 200,
  body: {
    access_token: "ya29.fresh",
    expires_in: 3599,
    scope: "https://www.googleapis.com/auth/calendar.readonly",
    token_type: "Bearer",
  },
};
const isToken = (r: Seen) => r.url.href.startsWith("https://oauth2.googleapis.com/token");

/** Exposes the protected hooks. */
class Harness extends GoogleCalendarForTest {
  list = (login: CalendarAccessProviderBase.Login) => this.listCalendars(login);
  fetch = (request: CalendarAccessProviderBase.FetchRequest) => this.fetchChanges(request);
  read = (row: CalendarAccessProviderBase.LandingRow) => this.parse(row);
}

const credentials = {
  clientId: "client-123.apps.googleusercontent.com",
  clientSecret: Redacted.make("shh"),
};
const harness = (layer: Layer.Layer<HttpClient.HttpClient>, configured = true) =>
  new Harness(undefined as never, layer, configured ? credentials : undefined, {
    backoff: "10 millis",
  });

const login = { login: "ana@example.com", secret: Redacted.make("1//refresh-token") };
const window = {
  ...login,
  providerCalendarId: "family05@group.calendar.google.com",
  from: DateTime.makeUnsafe("2026-11-12T00:00:00Z"),
  to: DateTime.makeUnsafe("2027-03-12T00:00:00Z"),
};

const event = (id: string, extra: Record<string, unknown> = {}) => ({
  kind: "calendar#event",
  etag: `"33${id}"`,
  id,
  status: "confirmed",
  htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
  created: "2026-11-01T10:00:00.000Z",
  updated: "2026-11-02T10:00:00.000Z",
  summary: `Event ${id}`,
  start: { dateTime: "2026-12-14T09:00:00-08:00", timeZone: "America/Los_Angeles" },
  end: { dateTime: "2026-12-14T10:00:00-08:00", timeZone: "America/Los_Angeles" },
  ...extra,
});

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);
const fail = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(Effect.flip(effect));

describe("listCalendars", () => {
  test("lists every calendar over two pages", async () => {
    const google = fakeGoogle((r) => {
      if (isToken(r)) return token;
      return r.url.searchParams.get("pageToken") === null
        ? {
            status: 200,
            body: {
              kind: "calendar#calendarList",
              nextPageToken: "page-2",
              items: [
                {
                  kind: "calendar#calendarListEntry",
                  id: "ana@example.com",
                  summary: "ana@example.com",
                  backgroundColor: "#9fe1e7",
                  primary: true,
                  accessRole: "owner",
                },
                {
                  kind: "calendar#calendarListEntry",
                  id: "family05@group.calendar.google.com",
                  summary: "Family",
                  summaryOverride: "Home",
                  backgroundColor: "#f83a22",
                  accessRole: "writer",
                },
              ],
            },
          }
        : {
            status: 200,
            body: {
              kind: "calendar#calendarList",
              nextSyncToken: "CPDAlvWDx70CEPDAlvWDx70CGAU=",
              items: [
                {
                  kind: "calendar#calendarListEntry",
                  id: "en.usa#holiday@group.v.calendar.google.com",
                  summary: "Holidays in United States",
                  accessRole: "reader",
                },
              ],
            },
          };
    });
    const calendars = await run(harness(google.layer).list(login));
    expect(calendars).toEqual([
      { providerCalendarId: "ana@example.com", name: "ana@example.com", color: "#9fe1e7" },
      { providerCalendarId: "family05@group.calendar.google.com", name: "Home", color: "#f83a22" },
      {
        providerCalendarId: "en.usa#holiday@group.v.calendar.google.com",
        name: "Holidays in United States",
      },
    ]);
    const [exchange, page1, page2] = google.seen;
    expect(exchange?.method).toBe("POST");
    expect(Object.fromEntries(exchange?.form ?? [])).toEqual({
      grant_type: "refresh_token",
      refresh_token: "1//refresh-token",
      client_id: credentials.clientId,
      client_secret: "shh",
    });
    expect(page1?.authorization).toBe("Bearer ya29.fresh");
    expect(page2?.url.searchParams.get("pageToken")).toBe("page-2");
  });

  test("invalid_grant means the credentials were revoked", async () => {
    const google = fakeGoogle(() => ({
      status: 400,
      body: { error: "invalid_grant", error_description: "Token has been expired or revoked." },
    }));
    const error = await fail(harness(google.layer).list(login));
    expect(error._tag).toBe("CredentialsRevoked");
  });

  test("a 401 with a fresh access token means the credentials were revoked", async () => {
    const google = fakeGoogle((r) =>
      isToken(r)
        ? token
        : { status: 401, body: { error: { code: 401, message: "Invalid Credentials" } } },
    );
    const error = await fail(harness(google.layer).list(login));
    expect(error._tag).toBe("CredentialsRevoked");
  });

  test("fails when Google is not configured", async () => {
    const google = fakeGoogle(() => token);
    const error = await fail(harness(google.layer, false).list(login));
    expect(error).toMatchObject({
      _tag: "CalendarAccessError",
      message: "Google Calendar is not configured.",
    });
    expect(google.seen).toHaveLength(0);
  });
});

describe("fetchChanges", () => {
  test("a full pull follows the pages and returns the sync token", async () => {
    const google = fakeGoogle((r) => {
      if (isToken(r)) return token;
      return r.url.searchParams.get("pageToken") === null
        ? {
            status: 200,
            body: {
              kind: "calendar#events",
              summary: "Family",
              nextPageToken: "p2",
              items: [event("a1"), event("b2")],
            },
          }
        : {
            status: 200,
            body: {
              kind: "calendar#events",
              summary: "Family",
              nextSyncToken: "sync-1",
              items: [event("c3")],
            },
          };
    });
    const result = await run(harness(google.layer).fetch({ ...window, cursor: undefined }));
    expect(result.full).toBe(true);
    expect(result.cursor).toBe("sync-1");
    expect(result.changes.map((c) => c.providerEventId)).toEqual(["a1", "b2", "c3"]);
    expect(result.changes.every((c) => c.change === "upserted")).toBe(true);
    expect(JSON.parse(result.changes[0]?.payload ?? "")).toEqual(event("a1"));

    const first = google.seen[1]!;
    expect(first.url.pathname).toBe(
      "/calendar/v3/calendars/family05%40group.calendar.google.com/events",
    );
    expect(Object.fromEntries(first.url.searchParams)).toEqual({
      timeMin: "2026-11-12T00:00:00.000Z",
      timeMax: "2027-03-12T00:00:00.000Z",
      singleEvents: "true",
      maxResults: "2500",
    });
    expect(google.seen[2]?.url.searchParams.get("pageToken")).toBe("p2");
    expect(google.seen[2]?.url.searchParams.get("timeMin")).toBe("2026-11-12T00:00:00.000Z");
  });

  test("an incremental fetch sends only the sync token, and keeps cancelled items", async () => {
    const cancelled = { kind: "calendar#event", etag: '"3399"', id: "gone1", status: "cancelled" };
    const google = fakeGoogle((r) =>
      isToken(r)
        ? token
        : {
            status: 200,
            body: {
              kind: "calendar#events",
              nextSyncToken: "sync-2",
              items: [event("a1", { summary: "Moved" }), cancelled],
            },
          },
    );
    const result = await run(harness(google.layer).fetch({ ...window, cursor: "sync-1" }));
    expect(result).toMatchObject({ full: false, cursor: "sync-2" });
    expect(result.changes).toEqual([
      {
        providerEventId: "a1",
        change: "upserted",
        payload: JSON.stringify(event("a1", { summary: "Moved" })),
      },
      { providerEventId: "gone1", change: "upserted", payload: JSON.stringify(cancelled) },
    ]);
    expect(Object.fromEntries(google.seen[1]!.url.searchParams)).toEqual({
      syncToken: "sync-1",
      singleEvents: "true",
      maxResults: "2500",
    });
  });

  test("410 Gone redoes a full pull", async () => {
    const google = fakeGoogle((r) => {
      if (isToken(r)) return token;
      if (r.url.searchParams.has("syncToken")) {
        return {
          status: 410,
          body: {
            error: {
              code: 410,
              message: "Sync token is no longer valid, a full sync is required.",
              errors: [{ domain: "global", reason: "fullSyncRequired" }],
            },
          },
        };
      }
      return {
        status: 200,
        body: { kind: "calendar#events", nextSyncToken: "sync-fresh", items: [event("a1")] },
      };
    });
    const result = await run(harness(google.layer).fetch({ ...window, cursor: "stale" }));
    expect(result).toMatchObject({ full: true, cursor: "sync-fresh" });
    expect(result.changes).toHaveLength(1);
    expect(google.seen.at(-1)?.url.searchParams.get("timeMin")).toBe("2026-11-12T00:00:00.000Z");
  });

  test("a 500 is retried", async () => {
    let calls = 0;
    const google = fakeGoogle((r) => {
      if (isToken(r)) return token;
      calls += 1;
      return calls === 1
        ? { status: 500, body: { error: { code: 500, message: "Backend Error" } } }
        : {
            status: 200,
            body: { kind: "calendar#events", nextSyncToken: "sync-1", items: [event("a1")] },
          };
    });
    const result = await run(harness(google.layer).fetch({ ...window, cursor: undefined }));
    expect(calls).toBe(2);
    expect(result.changes).toHaveLength(1);
  });

  test("a 500 that persists fails with CalendarAccessError", async () => {
    const google = fakeGoogle((r) => (isToken(r) ? token : { status: 503, body: "unavailable" }));
    const error = await fail(harness(google.layer).fetch({ ...window, cursor: undefined }));
    expect(error._tag).toBe("CalendarAccessError");
    expect(google.seen).toHaveLength(1 + 4);
  });
});

describe("parse", () => {
  const parse = (payload: unknown) =>
    harness(fakeGoogle(() => token).layer).read({
      providerEventId: "x",
      login: "Ana@Example.com",
      payload: typeof payload === "string" ? payload : JSON.stringify(payload),
    });

  test("a timed event, in UTC", () => {
    const parsed = parse(event("a1", { location: "Gym", description: "Bring shoes" }));
    expect(parsed).toMatchObject({
      _tag: "event",
      title: "Event a1",
      allDay: false,
      location: "Gym",
      notes: "Bring shoes",
      declined: false,
    });
    if (parsed._tag !== "event") throw new Error("not an event");
    expect(DateTime.formatIso(parsed.start)).toBe("2026-12-14T17:00:00.000Z");
    expect(DateTime.formatIso(parsed.end)).toBe("2026-12-14T18:00:00.000Z");
  });

  test("an all-day event, at midnight UTC with an exclusive end", () => {
    const parsed = parse(
      event("b2", {
        summary: undefined,
        start: { date: "2026-12-24" },
        end: { date: "2026-12-26" },
      }),
    );
    expect(parsed).toMatchObject({
      _tag: "event",
      title: "(No title)",
      allDay: true,
      declined: false,
    });
    if (parsed._tag !== "event") throw new Error("not an event");
    expect(DateTime.formatIso(parsed.start)).toBe("2026-12-24T00:00:00.000Z");
    expect(DateTime.formatIso(parsed.end)).toBe("2026-12-26T00:00:00.000Z");
    expect(parsed).not.toHaveProperty("location");
  });

  test("a cancelled event", () => {
    expect(parse({ kind: "calendar#event", id: "gone1", status: "cancelled" })).toEqual({
      _tag: "cancelled",
    });
  });

  test("declined by the member, as self or by email", () => {
    const attendees = (self: boolean, email: string, responseStatus: string) => ({
      attendees: [
        { email: "org@example.com", organizer: true, responseStatus: "accepted" },
        { email, ...(self ? { self: true } : {}), responseStatus },
      ],
    });
    expect(parse(event("c", attendees(true, "other@example.com", "declined")))).toMatchObject({
      declined: true,
    });
    expect(parse(event("c", attendees(false, "ana@example.com", "declined")))).toMatchObject({
      declined: true,
    });
    expect(parse(event("c", attendees(true, "ana@example.com", "accepted")))).toMatchObject({
      declined: false,
    });
    expect(parse(event("c", attendees(false, "bob@example.com", "declined")))).toMatchObject({
      declined: false,
    });
  });

  test("garbage is unparseable, never thrown", () => {
    for (const payload of [
      "{not json",
      "null",
      "[]",
      { id: 42 },
      event("d", { start: {} }),
      event("d", { start: { dateTime: "yesterday" } }),
      event("d", { start: { date: "2026-12-24" } }),
    ]) {
      expect(parse(payload)).toMatchObject({ _tag: "unparseable" });
    }
  });
});
