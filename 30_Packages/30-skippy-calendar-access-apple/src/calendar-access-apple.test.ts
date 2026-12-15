import type { CalendarAccessProviderBase } from "@h4hkit/skippy-calendar-access-postgres";
import { DateTime, Effect, Redacted } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { type Fetch, makeCalDav } from "./caldav";
import { AppleCalendar } from "./calendar-access-apple";

/** iCloud names the home with its port; URLs drop it. */
const HOME_SET = "https://p42-caldav.icloud.com:443/123/calendars/";
const HOME = new URL(HOME_SET).href;
const WORK = `${HOME}work/`;
const login = { login: "Ann@iCloud.com", secret: Redacted.make("app-pass") };
const from = DateTime.makeUnsafe("2026-12-01T00:00:00Z");
const to = DateTime.makeUnsafe("2027-01-01T00:00:00Z");

/** Lets the tests call the protected hooks. */
class Testable extends AppleCalendar {
  list = (l: CalendarAccessProviderBase.Login) => this.listCalendars(l);
  fetch = (r: CalendarAccessProviderBase.FetchRequest) => this.fetchChanges(r);
  read = (r: CalendarAccessProviderBase.LandingRow) => this.parse(r);
}

const multistatus = (body: string, extra = "") =>
  `<?xml version="1.0" encoding="UTF-8"?>
<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:A="http://apple.com/ns/ical/">${body}${extra}</multistatus>`;

const ok = (href: string, prop: string) =>
  `<response><href>${href}</href><propstat><prop>${prop}</prop><status>HTTP/1.1 200 OK</status></propstat></response>`;

const ics = (...events: Array<string>) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Apple Inc.//iCloud//EN",
    ...events,
    "END:VCALENDAR",
  ].join("\r\n");

const SINGLE = ics(
  "BEGIN:VEVENT",
  "UID:single",
  "DTSTART:20261205T150000Z",
  "DTEND:20261205T160000Z",
  "SUMMARY:Dentist",
  "END:VEVENT",
);

const RECURRING_EXPANDED = ics(
  "BEGIN:VEVENT",
  "UID:weekly",
  "RECURRENCE-ID:20261207T090000Z",
  "DTSTART:20261207T090000Z",
  "DTEND:20261207T093000Z",
  "SUMMARY:Standup",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:weekly",
  "RECURRENCE-ID:20261214T090000Z",
  "DTSTART:20261214T100000Z",
  "DTEND:20261214T103000Z",
  "SUMMARY:Standup (moved)",
  "END:VEVENT",
);

const calendarData = (href: string, data: string) =>
  ok(href, `<getetag>"1"</getetag><C:calendar-data><![CDATA[${data}]]></C:calendar-data>`);

interface Request {
  readonly method: string;
  readonly url: string;
  readonly body: string;
}

const xml = (body: string, status = 207) =>
  new Response(body, { status, headers: { "content-type": "application/xml; charset=utf-8" } });

/** A fake iCloud: answers by method, URL and the report in the body; records every request. */
const fakeICloud = (answer: (request: Request) => Response | undefined) => {
  const requests: Array<Request> = [];
  const fetch: Fetch = async (input, init) => {
    const request = {
      method: init?.method ?? "GET",
      url: input instanceof Request ? input.url : input.toString(),
      body: typeof init?.body === "string" ? init.body : "",
    };
    requests.push(request);
    const response = answer(request);
    if (response === undefined) throw new Error(`unexpected ${request.method} ${request.url}`);
    return response;
  };
  return { fetch, requests };
};

const apple = (fetch: Fetch) => new Testable(undefined as never, makeCalDav(fetch));
const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);
const runFail = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(Effect.flip(effect));

const discovery = (request: Request): Response | undefined => {
  if (request.method !== "PROPFIND") return undefined;
  if (request.url === "https://caldav.icloud.com/")
    return xml(
      multistatus(
        ok("/", "<current-user-principal><href>/123/principal/</href></current-user-principal>"),
      ),
    );
  if (request.url === "https://caldav.icloud.com/123/principal/")
    return xml(
      multistatus(
        ok(
          "/123/principal/",
          `<C:calendar-home-set><href>${HOME_SET}</href></C:calendar-home-set>`,
        ),
      ),
    );
  if (request.url === HOME)
    return xml(
      multistatus(
        ok("/123/calendars/", "<resourcetype><collection/></resourcetype>") +
          ok(
            "/123/calendars/work/",
            `<displayname>Work</displayname><resourcetype><collection/><C:calendar/></resourcetype>
             <A:calendar-color symbolic-color="custom">#FF2968FF</A:calendar-color>
             <C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set>`,
          ) +
          ok(
            "/123/calendars/reminders/",
            `<displayname>Reminders</displayname><resourcetype><collection/><C:calendar/></resourcetype>
             <C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set>`,
          ) +
          ok(
            "/123/calendars/inbox/",
            "<displayname>Inbox</displayname><resourcetype><collection/><C:schedule-inbox/></resourcetype>",
          ),
      ),
    );
  return undefined;
};

const request = (cursor: string | undefined): CalendarAccessProviderBase.FetchRequest => ({
  ...login,
  providerCalendarId: WORK,
  cursor,
  from,
  to,
});

/** The full pull: sync-token by PROPFIND, then the expanded calendar-query. */
const fullPull = (request: Request): Response | undefined => {
  if (request.method === "PROPFIND" && request.url === WORK)
    return xml(
      multistatus(ok("/123/calendars/work/", "<sync-token>https://icloud/sync/10</sync-token>")),
    );
  if (request.method === "REPORT" && request.body.includes("calendar-query"))
    return xml(
      multistatus(
        calendarData("/123/calendars/work/single.ics", SINGLE) +
          calendarData("/123/calendars/work/weekly.ics", RECURRING_EXPANDED),
      ),
    );
  return undefined;
};

describe("listCalendars", () => {
  test("lists the calendars that hold events, with their colours trimmed", async () => {
    const icloud = fakeICloud(discovery);
    const calendars = await run(apple(icloud.fetch).list(login));
    expect(calendars).toEqual([{ providerCalendarId: WORK, name: "Work", color: "#FF2968" }]);
    expect(icloud.requests[0]?.body).toContain("current-user-principal");
  });

  test("a 401 means the credentials were revoked", async () => {
    const icloud = fakeICloud(() => new Response("Unauthorized", { status: 401 }));
    const error = await runFail(apple(icloud.fetch).list(login));
    expect(error._tag).toBe("CredentialsRevoked");
  });

  test("a server error is a CalendarAccessError", async () => {
    const icloud = fakeICloud(() => new Response("boom", { status: 500 }));
    const error = await runFail(apple(icloud.fetch).list(login));
    expect(error._tag).toBe("CalendarAccessError");
  });
});

describe("fetchChanges", () => {
  test("without a cursor: the window, split into occurrences, and the sync token", async () => {
    const icloud = fakeICloud(fullPull);
    const result = await run(apple(icloud.fetch).fetch(request(undefined)));
    expect(result.full).toBe(true);
    expect(result.cursor).toBe("https://icloud/sync/10");
    expect(result.changes.map((c) => [c.providerEventId, c.change])).toEqual([
      ["/123/calendars/work/single.ics", "upserted"],
      ["/123/calendars/work/weekly.ics", "removed"],
      ["/123/calendars/work/weekly.ics#20261207T090000Z", "upserted"],
      ["/123/calendars/work/weekly.ics#20261214T090000Z", "upserted"],
    ]);
    // A single event lands untouched; an occurrence is a VCALENDAR around its one VEVENT.
    expect(result.changes[0]?.payload).toBe(SINGLE);
    const occurrence = result.changes[3]?.payload ?? "";
    expect(occurrence.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(occurrence).toContain("Standup (moved)");
    expect(occurrence).toContain("PRODID:-//Apple Inc.//iCloud//EN");

    const query = icloud.requests.find((r) => r.body.includes("calendar-query"));
    expect(query?.body).toContain('start="20261201T000000Z"');
    expect(query?.body).toMatch(/expand start="20261201T000000Z" end="20270101T000000Z"/);
  });

  test("with a cursor: a sync-collection, the changed objects multigot, the gone ones removed", async () => {
    const icloud = fakeICloud((r) => {
      if (r.method === "REPORT" && r.body.includes("sync-collection")) {
        expect(r.body).toContain("https://icloud/sync/10");
        return xml(
          multistatus(
            ok("/123/calendars/work/single.ics", `<getetag>"2"</getetag>`) +
              `<response><href>/123/calendars/work/old.ics</href><status>HTTP/1.1 404 Not Found</status></response>`,
            "<sync-token>https://icloud/sync/11</sync-token>",
          ),
        );
      }
      if (r.method === "REPORT" && r.body.includes("calendar-multiget")) {
        expect(r.body).toContain("/123/calendars/work/single.ics");
        expect(r.body).toContain("expand");
        return xml(multistatus(calendarData("/123/calendars/work/single.ics", SINGLE)));
      }
      return undefined;
    });
    const result = await run(apple(icloud.fetch).fetch(request("https://icloud/sync/10")));
    expect(result).toEqual({
      full: false,
      cursor: "https://icloud/sync/11",
      changes: [
        { providerEventId: "/123/calendars/work/old.ics", change: "removed" },
        { providerEventId: "/123/calendars/work/single.ics", change: "upserted", payload: SINGLE },
      ],
    });
  });

  test("an invalid sync token is a full pull after all", async () => {
    const icloud = fakeICloud((r) => {
      if (r.method === "REPORT" && r.body.includes("sync-collection"))
        return xml(`<?xml version="1.0"?><error xmlns="DAV:"><valid-sync-token/></error>`, 403);
      return fullPull(r);
    });
    const result = await run(apple(icloud.fetch).fetch(request("https://icloud/sync/1")));
    expect(result.full).toBe(true);
    expect(result.cursor).toBe("https://icloud/sync/10");
    expect(result.changes).toHaveLength(4);
  });

  test("a 403 that isn't about the sync token means the credentials were revoked", async () => {
    const icloud = fakeICloud(() => new Response("Forbidden", { status: 403 }));
    const error = await runFail(apple(icloud.fetch).fetch(request("https://icloud/sync/1")));
    expect(error._tag).toBe("CredentialsRevoked");
  });

  test("a recurring event the server didn't expand is expanded here", async () => {
    const unexpanded = ics(
      "BEGIN:VEVENT",
      "UID:daily",
      "DTSTART:20261230T080000Z",
      "DTEND:20261230T083000Z",
      "RRULE:FREQ=DAILY;COUNT=5",
      "SUMMARY:Run",
      "END:VEVENT",
    );
    const icloud = fakeICloud((r) =>
      r.body.includes("calendar-query")
        ? xml(multistatus(calendarData("/123/calendars/work/daily.ics", unexpanded)))
        : fullPull(r),
    );
    const result = await run(apple(icloud.fetch).fetch(request(undefined)));
    expect(result.changes.map((c) => c.providerEventId)).toEqual([
      "/123/calendars/work/daily.ics",
      "/123/calendars/work/daily.ics#20261230T080000Z",
      "/123/calendars/work/daily.ics#20261231T080000Z",
    ]);
    expect(result.changes[2]?.payload).not.toContain("RRULE");
  });
});

describe("parse", () => {
  const parse = (payload: string) =>
    apple(fakeICloud(() => undefined).fetch).read({
      providerEventId: "/x.ics",
      payload,
      login: login.login,
    });
  const iso = (d: DateTime.Utc) => DateTime.formatIso(d);

  test("a timed event in a VTIMEZONE's zone, as UTC", () => {
    const parsed = parse(
      ics(
        "BEGIN:VTIMEZONE",
        "TZID:America/New_York",
        "BEGIN:STANDARD",
        "DTSTART:19701101T020000",
        "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
        "TZOFFSETFROM:-0400",
        "TZOFFSETTO:-0500",
        "END:STANDARD",
        "BEGIN:DAYLIGHT",
        "DTSTART:19700308T020000",
        "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
        "TZOFFSETFROM:-0500",
        "TZOFFSETTO:-0400",
        "END:DAYLIGHT",
        "END:VTIMEZONE",
        "BEGIN:VEVENT",
        "UID:a",
        "DTSTART;TZID=America/New_York:20261205T090000",
        "DTEND;TZID=America/New_York:20261205T103000",
        "SUMMARY:Breakfast",
        "LOCATION:Diner",
        "DESCRIPTION:Bring cash",
        "END:VEVENT",
      ),
    );
    expect(parsed._tag).toBe("event");
    if (parsed._tag !== "event") return;
    expect(iso(parsed.start)).toBe("2026-12-05T14:00:00.000Z");
    expect(iso(parsed.end)).toBe("2026-12-05T15:30:00.000Z");
    expect(parsed).toMatchObject({
      title: "Breakfast",
      location: "Diner",
      notes: "Bring cash",
      allDay: false,
      declined: false,
    });
  });

  test("a TZID without a VTIMEZONE falls back to the IANA zone", () => {
    const parsed = parse(
      ics("BEGIN:VEVENT", "UID:a", "DTSTART;TZID=Europe/Paris:20260701T120000", "END:VEVENT"),
    );
    expect(parsed._tag === "event" && iso(parsed.start)).toBe("2026-07-01T10:00:00.000Z");
    expect(parsed._tag === "event" && iso(parsed.end)).toBe("2026-07-01T10:00:00.000Z");
  });

  test("an all-day event runs midnight to midnight UTC, end exclusive", () => {
    const oneDay = parse(ics("BEGIN:VEVENT", "UID:a", "DTSTART;VALUE=DATE:20261224", "END:VEVENT"));
    expect(oneDay).toMatchObject({ _tag: "event", allDay: true, title: "(No title)" });
    if (oneDay._tag !== "event") return;
    expect(iso(oneDay.start)).toBe("2026-12-24T00:00:00.000Z");
    expect(iso(oneDay.end)).toBe("2026-12-25T00:00:00.000Z");

    const twoDays = parse(
      ics("BEGIN:VEVENT", "UID:a", "DTSTART;VALUE=DATE:20261224", "DURATION:P2D", "END:VEVENT"),
    );
    expect(twoDays._tag === "event" && iso(twoDays.end)).toBe("2026-12-26T00:00:00.000Z");
  });

  test("a cancelled event", () => {
    expect(
      parse(
        ics("BEGIN:VEVENT", "UID:a", "DTSTART:20261205T150000Z", "STATUS:CANCELLED", "END:VEVENT"),
      ),
    ).toEqual({ _tag: "cancelled" });
  });

  test("declined by the account's login, whatever its case", () => {
    const parsed = parse(
      ics(
        "BEGIN:VEVENT",
        "UID:a",
        "DTSTART:20261205T150000Z",
        "ATTENDEE;PARTSTAT=ACCEPTED:mailto:bob@example.com",
        "ATTENDEE;CN=Ann;PARTSTAT=DECLINED:mailto:ann@icloud.com",
        "END:VEVENT",
      ),
    );
    expect(parsed).toMatchObject({ _tag: "event", declined: true });
  });

  test("declined as iCloud writes it: a principal path, the address in EMAIL", () => {
    const parsed = parse(
      ics(
        "BEGIN:VEVENT",
        "UID:a",
        "DTSTART:20261205T150000Z",
        "ORGANIZER;CN=Spam;EMAIL=spam@example.com:/aSPAM/principal/",
        "ATTENDEE;CN=Spam;EMAIL=spam@example.com;PARTSTAT=ACCEPTED:/aSPAM/principal/",
        "ATTENDEE;CUTYPE=INDIVIDUAL;PARTSTAT=DECLINED;CN=Ann;EMAIL=Ann@iCloud.com:/aANN/principal/",
        "END:VEVENT",
      ),
    );
    expect(parsed).toMatchObject({ _tag: "event", declined: true });
  });

  test("garbage is unparseable, never thrown", () => {
    expect(parse("not a calendar")._tag).toBe("unparseable");
    expect(parse(ics("BEGIN:VEVENT", "UID:a", "END:VEVENT"))).toEqual({
      _tag: "unparseable",
      reason: "no DTSTART",
    });
    expect(parse(ics("BEGIN:VTODO", "UID:a", "END:VTODO"))).toEqual({
      _tag: "unparseable",
      reason: "no VEVENT",
    });
  });
});
