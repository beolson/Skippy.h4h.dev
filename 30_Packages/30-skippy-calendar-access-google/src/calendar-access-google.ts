import { ResourceAccess } from "@h4hkit/service-ifx";
import { CalendarAccessProviderBase } from "@h4hkit/skippy-calendar-access-postgres";
import {
  CalendarAccessProvider,
  CalendarAccessError,
} from "@h4hkit/skippy-calendar-access-contract";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { Config, DateTime, Effect, type Layer, Option, Result, Schema } from "effect";
import { FetchHttpClient, type HttpClient } from "effect/http";
import { GoogleApi, type GoogleApiOptions, type GoogleCredentials } from "./google-api";

const TimeSchema = Schema.Struct({
  date: Schema.optional(Schema.String),
  dateTime: Schema.optional(Schema.String),
});

/** The fields of a Google event that the shared calendar reads. */
const GoogleEvent = Schema.Struct({
  id: Schema.String,
  status: Schema.optional(Schema.String),
  summary: Schema.optional(Schema.String),
  location: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  start: Schema.optional(TimeSchema),
  end: Schema.optional(TimeSchema),
  attendees: Schema.optional(
    Schema.Array(
      Schema.Struct({
        email: Schema.optional(Schema.String),
        self: Schema.optional(Schema.Boolean),
        responseStatus: Schema.optional(Schema.String),
      }),
    ),
  ),
});
const decodeEvent = Schema.decodeUnknownResult(Schema.fromJsonString(GoogleEvent));

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A Google start or end: a date (all-day, midnight UTC) or an RFC 3339 instant. */
const readTime = (
  time: typeof TimeSchema.Type | undefined,
): { readonly at: DateTime.Utc; readonly allDay: boolean } | string => {
  if (time?.date !== undefined) {
    if (!DATE.test(time.date)) return `bad date ${time.date}`;
    const at = DateTime.make(`${time.date}T00:00:00Z`);
    return Option.isSome(at)
      ? { at: DateTime.toUtc(at.value), allDay: true }
      : `bad date ${time.date}`;
  }
  if (time?.dateTime !== undefined) {
    const at = DateTime.make(time.dateTime);
    return Option.isSome(at)
      ? { at: DateTime.toUtc(at.value), allDay: false }
      : `bad dateTime ${time.dateTime}`;
  }
  return "no date or dateTime";
};

const notConfigured = Effect.fail(
  new CalendarAccessError({ message: "Google Calendar is not configured." }),
);

/** Google Calendar, over its REST API. */
class GoogleCalendar extends CalendarAccessProviderBase {
  protected readonly provider = "google" as const;
  private readonly api: GoogleApi | undefined;

  constructor(
    db: EffectPgDatabase,
    http: Layer.Layer<HttpClient.HttpClient>,
    credentials: GoogleCredentials | undefined,
    options?: GoogleApiOptions,
  ) {
    super(db);
    this.api = credentials === undefined ? undefined : new GoogleApi(http, credentials, options);
  }

  protected listCalendars(login: CalendarAccessProviderBase.Login) {
    const api = this.api;
    if (api === undefined) return notConfigured;
    return Effect.gen(function* () {
      const token = yield* api.accessToken(login.secret);
      const entries = yield* api.calendarList(token);
      return entries.map((entry): CalendarAccessProviderBase.ProviderCalendar => ({
        providerCalendarId: entry.id,
        name: entry.summaryOverride ?? entry.summary ?? entry.id,
        ...(entry.backgroundColor === undefined ? {} : { color: entry.backgroundColor }),
      }));
    }).pipe(Effect.withSpan("GoogleCalendar.listCalendars"));
  }

  protected fetchChanges(request: CalendarAccessProviderBase.FetchRequest) {
    const api = this.api;
    if (api === undefined) return notConfigured;
    return Effect.gen(function* () {
      const token = yield* api.accessToken(request.secret);
      const full = api.eventsInWindow(
        token,
        request.providerCalendarId,
        DateTime.formatIso(request.from),
        DateTime.formatIso(request.to),
      );
      const { result, isFull } =
        request.cursor === undefined
          ? { result: yield* full, isFull: true }
          : yield* api.eventsSince(token, request.providerCalendarId, request.cursor).pipe(
              Effect.map((result) => ({ result, isFull: false })),
              Effect.catchTag("SyncTokenGone", () =>
                Effect.map(full, (result) => ({ result, isFull: true })),
              ),
            );
      return {
        full: isFull,
        cursor: result.nextSyncToken,
        changes: result.items.map((item): CalendarAccessProviderBase.RawChange => ({
          providerEventId: item.id,
          change: "upserted",
          payload: item.json,
        })),
      };
    }).pipe(Effect.withSpan("GoogleCalendar.fetchChanges"));
  }

  protected parse(row: CalendarAccessProviderBase.LandingRow): CalendarAccessProviderBase.Parsed {
    const decoded = decodeEvent(row.payload);
    if (Result.isFailure(decoded)) return { _tag: "unparseable", reason: String(decoded.failure) };
    const event = decoded.success;
    if (event.status === "cancelled") return { _tag: "cancelled" };
    const start = readTime(event.start);
    if (typeof start === "string") return { _tag: "unparseable", reason: `start: ${start}` };
    const end = readTime(event.end);
    if (typeof end === "string") return { _tag: "unparseable", reason: `end: ${end}` };
    if (start.allDay !== end.allDay)
      return { _tag: "unparseable", reason: "start and end differ in kind" };
    if (DateTime.isLessThan(end.at, start.at))
      return { _tag: "unparseable", reason: "end is before start" };
    const login = row.login.toLowerCase();
    const declined = (event.attendees ?? []).some(
      (attendee) =>
        (attendee.self === true || attendee.email?.toLowerCase() === login) &&
        attendee.responseStatus === "declined",
    );
    return {
      _tag: "event",
      title: event.summary ?? "(No title)",
      start: start.at,
      end: end.at,
      allDay: start.allDay,
      ...(event.location === undefined ? {} : { location: event.location }),
      ...(event.description === undefined ? {} : { notes: event.description }),
      declined,
    };
  }
}

/** For tests: the class itself, which the package does not export. */
export const GoogleCalendarForTest = GoogleCalendar;

export const CalendarAccessProviderGoogle = ResourceAccess.layer(
  CalendarAccessProvider,
  Effect.gen(function* () {
    const { drizzle: db } = yield* DatabaseUtility;
    const clientId = yield* Config.option(Config.String("GOOGLE_CLIENT_ID"));
    const clientSecret = yield* Config.option(Config.Redacted("GOOGLE_CLIENT_SECRET"));
    const credentials = Option.getOrUndefined(Option.all({ clientId, clientSecret }));
    return new GoogleCalendar(db, FetchHttpClient.layer, credentials);
  }),
);
