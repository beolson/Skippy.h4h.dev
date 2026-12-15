import type {
  CalendarAccessError,
  CredentialsRevoked,
} from "@h4hkit/skippy-calendar-access-contract";
import type { DateTime, Effect, Redacted } from "effect";

/**
 * What each provider does differently: the hooks a subclass of `CalendarAccessProviderBase` implements.
 * Everything else (storage, landing, digest rules, events and their versions) is the base's.
 */

/** Who to sign in as at the provider. */
export interface Login {
  /** Google email or Apple ID. */
  readonly login: string;
  /** Google refresh token or Apple app-specific password. */
  readonly secret: Redacted.Redacted<string>;
}

/** One calendar at the provider. */
export interface ProviderCalendar {
  /** Google calendar id; CalDAV calendar URL. Stable for the calendar's life. */
  readonly providerCalendarId: string;
  readonly name: string;
  /** A CSS colour, such as `#3f51b5`, when the provider has one. */
  readonly color?: string;
}

/** What to fetch from one selected calendar. */
export interface FetchRequest extends Login {
  readonly providerCalendarId: string;
  /**
   * The provider's sync token for this calendar after the last fetch, or undefined for a full
   * pull of the window.
   */
  readonly cursor: string | undefined;
  /** The window of events to pull: start of day minus look back to start of day plus look ahead. */
  readonly from: DateTime.Utc;
  readonly to: DateTime.Utc;
}

/** One raw change, exactly as the provider returned it. */
export interface RawChange {
  /**
   * The provider's id for the event, unique within its calendar: a Google event id (one per
   * occurrence, since recurring events are expanded); a CalDAV href, plus `#` and the
   * occurrence's RECURRENCE-ID for each occurrence of a recurring event.
   *
   * A removal of `x` also removes every event whose id starts with `x#`, so removing a CalDAV
   * href removes all its occurrences. An upsert in the same batch keeps its event.
   */
  readonly providerEventId: string;
  readonly change: "upserted" | "removed";
  /** Google's event JSON or CalDAV's iCalendar text, untouched. Absent for a removal. */
  readonly payload?: string;
}

export interface FetchResult {
  /**
   * The provider rejected the cursor (Google 410 Gone; CalDAV invalid sync token), so this is a
   * full pull of the window after all.
   */
  readonly full: boolean;
  /** The sync token to start the next fetch from, if the provider gave one. */
  readonly cursor: string | undefined;
  readonly changes: ReadonlyArray<RawChange>;
}

/** One raw landing row, read by `parse`. */
export interface LandingRow {
  readonly providerEventId: string;
  readonly payload: string;
  /** The login the account syncs as, to find the member's own attendance. */
  readonly login: string;
}

/** What one raw row means for the shared calendar. */
export type Parsed =
  | {
      readonly _tag: "event";
      readonly title: string;
      readonly start: DateTime.Utc;
      readonly end: DateTime.Utc;
      /** All-day events start and end at midnight UTC on their dates; end is exclusive. */
      readonly allDay: boolean;
      readonly location?: string;
      readonly notes?: string;
      /** The member (the account's login) declined the invitation. */
      readonly declined: boolean;
    }
  /** The event was cancelled: it is removed. */
  | { readonly _tag: "cancelled" }
  /** The row can't be read; `reason` says why. Nothing changes for its event. */
  | { readonly _tag: "unparseable"; readonly reason: string };

export type HookError = CalendarAccessError | CredentialsRevoked;

/** The hooks, as a subclass implements them. */
export interface ProviderHooks {
  listCalendars(login: Login): Effect.Effect<ReadonlyArray<ProviderCalendar>, HookError>;
  fetchChanges(request: FetchRequest): Effect.Effect<FetchResult, HookError>;
  parse(row: LandingRow): Parsed;
}
