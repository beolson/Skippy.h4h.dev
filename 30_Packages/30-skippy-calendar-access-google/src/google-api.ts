import { CalendarAccessError, CredentialsRevoked } from "@h4hkit/skippy-calendar-access-contract";
import { Data, Duration, Effect, type Layer, Redacted, Schedule, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";

/**
 * The Google Calendar REST API, as this package uses it: the refresh-token exchange, the calendar
 * list and the events list. Each request has its own timeout, is retried on 5xx and 429 with
 * exponential backoff, and is traced.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CALENDAR_LIST_URL = "https://www.googleapis.com/calendar/v3/users/me/calendarList";
const eventsUrl = (calendarId: string) =>
  `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;

/** The OAuth client this app is registered as at Google. */
export interface GoogleCredentials {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
}

export interface GoogleApiOptions {
  /** Per attempt. */
  readonly timeout?: Duration.Input;
  /** The first backoff delay; it doubles on each retry. */
  readonly backoff?: Duration.Input;
  /** Retries after the first attempt. */
  readonly retries?: number;
}

/** The sync token was rejected (HTTP 410 Gone): the caller must do a full pull. */
export class SyncTokenGone extends Data.TaggedError("SyncTokenGone")<{}> {}

export type GoogleApiError = CalendarAccessError | CredentialsRevoked;

const TokenResponse = Schema.Struct({ access_token: Schema.String });
const TokenError = Schema.Struct({ error: Schema.String });

const CalendarListPage = Schema.Struct({
  items: Schema.optional(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        summary: Schema.optional(Schema.String),
        summaryOverride: Schema.optional(Schema.String),
        backgroundColor: Schema.optional(Schema.String),
      }),
    ),
  ),
  nextPageToken: Schema.optional(Schema.String),
});

const EventsPage = Schema.Struct({
  // Each item is kept exactly as Google returned it; only its id is read here.
  items: Schema.optional(Schema.Array(Schema.Unknown)),
  nextPageToken: Schema.optional(Schema.String),
  nextSyncToken: Schema.optional(Schema.String),
});
const EventId = Schema.Struct({ id: Schema.String });

export interface CalendarListEntry {
  readonly id: string;
  readonly summary?: string | undefined;
  readonly summaryOverride?: string | undefined;
  readonly backgroundColor?: string | undefined;
}

export interface EventItem {
  readonly id: string;
  /** The item's JSON, as Google returned it. */
  readonly json: string;
}

export interface EventsResult {
  readonly items: ReadonlyArray<EventItem>;
  readonly nextSyncToken: string | undefined;
}

interface Reply {
  readonly status: number;
  readonly body: string;
}

const failure = (message: string, cause?: unknown) =>
  new CalendarAccessError(cause === undefined ? { message } : { message, cause });

/**
 * Why Google refused, from its error body: the reason code and message, such as
 * `SERVICE_DISABLED: Google Calendar API has not been used in project …`. Never the request, so
 * never a token. Empty when the body isn't Google's error JSON.
 */
export const refusalReason = (body: string): string => {
  try {
    const error = (JSON.parse(body) as { error?: unknown }).error;
    if (typeof error !== "object" || error === null) return "";
    const { message, status, details, errors } = error as {
      message?: unknown;
      status?: unknown;
      details?: ReadonlyArray<{ reason?: unknown }>;
      errors?: ReadonlyArray<{ reason?: unknown }>;
    };
    const reason = [
      details?.find((d) => typeof d.reason === "string")?.reason,
      errors?.[0]?.reason,
      status,
    ].find((each) => typeof each === "string");
    const text = [reason, message].filter((each) => typeof each === "string").join(": ");
    return text.length > 300 ? `${text.slice(0, 300)}…` : text;
  } catch {
    return "";
  }
};

const refused = (what: string, reply: Reply) => {
  const reason = refusalReason(reply.body);
  return failure(`Google refused to ${what} (HTTP ${reply.status}${reason ? `, ${reason}` : ""}).`);
};

const decodeJson =
  <S extends Schema.Top & { readonly DecodingServices: never }>(schema: S, what: string) =>
  (body: string): Effect.Effect<S["Type"], CalendarAccessError> =>
    Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(body).pipe(
      Effect.mapError((cause) => failure(`Google returned an unexpected ${what}.`, cause)),
    );

export class GoogleApi {
  private readonly timeout: Duration.Duration;
  private readonly backoff: Duration.Duration;
  private readonly retries: number;

  constructor(
    private readonly http: Layer.Layer<HttpClient.HttpClient>,
    private readonly credentials: GoogleCredentials,
    options: GoogleApiOptions = {},
  ) {
    this.timeout = Duration.fromInputUnsafe(options.timeout ?? "30 seconds");
    this.backoff = Duration.fromInputUnsafe(options.backoff ?? "500 millis");
    this.retries = options.retries ?? 3;
  }

  /** Sends one request, with timeout and retries, and reads the whole body. */
  private send(
    request: HttpClientRequest.HttpClientRequest,
  ): Effect.Effect<Reply, CalendarAccessError> {
    const { timeout, backoff, retries } = this;
    return Effect.gen(function* () {
      const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.timeout(timeout),
        HttpClient.retryTransient({ schedule: Schedule.exponential(backoff), times: retries }),
      );
      const response = yield* client.execute(request);
      const body = yield* response.text;
      return { status: response.status, body };
    }).pipe(
      Effect.provide(this.http),
      Effect.mapError((cause) => failure("Google Calendar could not be reached.", cause)),
    );
  }

  /** Exchanges a refresh token for an access token. */
  readonly accessToken = Effect.fn("GoogleApi.accessToken")(function* (
    this: GoogleApi,
    refreshToken: Redacted.Redacted<string>,
  ) {
    const reply = yield* this.send(
      HttpClientRequest.post(TOKEN_URL).pipe(
        HttpClientRequest.acceptJson,
        HttpClientRequest.bodyUrlParams({
          grant_type: "refresh_token",
          refresh_token: Redacted.value(refreshToken),
          client_id: this.credentials.clientId,
          client_secret: Redacted.value(this.credentials.clientSecret),
        }),
      ),
    );
    if (reply.status === 200) {
      const token = yield* decodeJson(TokenResponse, "token response")(reply.body);
      return Redacted.make(token.access_token);
    }
    const error = Schema.decodeUnknownOption(Schema.fromJsonString(TokenError))(reply.body);
    if (reply.status === 400 && error._tag === "Some" && error.value.error === "invalid_grant") {
      return yield* new CredentialsRevoked({
        message: "Google no longer accepts this account's sign-in: reconnect it.",
      });
    }
    return yield* failure(
      `Google refused the token exchange (HTTP ${reply.status}${error._tag === "Some" ? `, ${error.value.error}` : ""}).`,
    );
  });

  /** A GET to the Calendar API, with the access token; 401 means the grant is gone. */
  private calendarGet(
    accessToken: Redacted.Redacted<string>,
    url: string,
    params: Record<string, string | undefined>,
  ): Effect.Effect<Reply, GoogleApiError> {
    const urlParams: Record<string, string> = {};
    for (const [key, value] of Object.entries(params))
      if (value !== undefined) urlParams[key] = value;
    return this.send(
      HttpClientRequest.get(url).pipe(
        HttpClientRequest.acceptJson,
        HttpClientRequest.bearerToken(Redacted.value(accessToken)),
        HttpClientRequest.setUrlParams(urlParams),
      ),
    ).pipe(
      Effect.flatMap((reply) =>
        reply.status === 401
          ? Effect.fail(
              new CredentialsRevoked({
                message: "Google rejected a fresh access token for this account: reconnect it.",
              }),
            )
          : Effect.succeed(reply),
      ),
    );
  }

  /** Every calendar in the account's calendar list, following its pages. */
  readonly calendarList = Effect.fn("GoogleApi.calendarList")(function* (
    this: GoogleApi,
    accessToken: Redacted.Redacted<string>,
  ) {
    const entries: Array<CalendarListEntry> = [];
    let pageToken: string | undefined;
    do {
      const reply = yield* this.calendarGet(accessToken, CALENDAR_LIST_URL, {
        maxResults: "250",
        pageToken,
      });
      if (reply.status !== 200) {
        return yield* refused("list the calendars", reply);
      }
      const page = yield* decodeJson(CalendarListPage, "calendar list")(reply.body);
      entries.push(...(page.items ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    return entries as ReadonlyArray<CalendarListEntry>;
  });

  /** Every event in one calendar that overlaps the window (RFC 3339), for a full pull. */
  readonly eventsInWindow = Effect.fn("GoogleApi.eventsInWindow")(function* (
    this: GoogleApi,
    accessToken: Redacted.Redacted<string>,
    calendarId: string,
    timeMin: string,
    timeMax: string,
  ) {
    yield* Effect.annotateCurrentSpan({ calendarId });
    const reply = yield* this.eventPages(accessToken, calendarId, { timeMin, timeMax });
    if (reply._tag === "refused") {
      return yield* refused("list the events of a calendar", reply.reply);
    }
    return reply.result;
  });

  /**
   * Every change in one calendar since a sync token. Google forbids timeMin and timeMax with a
   * sync token, and includes deleted (cancelled) events. A rejected token (HTTP 410 Gone) fails
   * with `SyncTokenGone`.
   */
  readonly eventsSince = Effect.fn("GoogleApi.eventsSince")(function* (
    this: GoogleApi,
    accessToken: Redacted.Redacted<string>,
    calendarId: string,
    syncToken: string,
  ) {
    yield* Effect.annotateCurrentSpan({ calendarId });
    const reply = yield* this.eventPages(accessToken, calendarId, { syncToken });
    if (reply._tag === "refused") {
      if (reply.status === 410) return yield* new SyncTokenGone();
      return yield* refused("list the changes of a calendar", reply.reply);
    }
    return reply.result;
  });

  /**
   * events.list, following the pages to the end. Recurring events are expanded into their
   * occurrences. Stops at the first page Google refuses, with its status.
   */
  private eventPages(
    accessToken: Redacted.Redacted<string>,
    calendarId: string,
    params: Record<string, string>,
  ): Effect.Effect<
    | { readonly _tag: "ok"; readonly result: EventsResult }
    | { readonly _tag: "refused"; readonly status: number; readonly reply: Reply },
    GoogleApiError
  > {
    return Effect.gen({ self: this }, function* () {
      const items: Array<EventItem> = [];
      let pageToken: string | undefined;
      let nextSyncToken: string | undefined;
      do {
        const reply = yield* this.calendarGet(accessToken, eventsUrl(calendarId), {
          ...params,
          singleEvents: "true",
          maxResults: "2500",
          pageToken,
        });
        if (reply.status !== 200) return { _tag: "refused", status: reply.status, reply } as const;
        const page = yield* decodeJson(EventsPage, "events list")(reply.body);
        for (const item of page.items ?? []) {
          const { id } = yield* Schema.decodeUnknownEffect(EventId)(item).pipe(
            Effect.mapError((cause) => failure("Google returned an event without an id.", cause)),
          );
          items.push({ id, json: JSON.stringify(item) });
        }
        pageToken = page.nextPageToken;
        nextSyncToken = page.nextSyncToken ?? nextSyncToken;
      } while (pageToken !== undefined);
      return { _tag: "ok", result: { items, nextSyncToken } } as const;
    });
  }
}
