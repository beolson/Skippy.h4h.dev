/**
 * What the calendar module's services share: errors, batching and mapping rows to records.
 * Private to the package.
 */
import {
  CalendarAccessError,
  CalendarRecord,
  CredentialsRevoked,
  EventReadOnly,
  type LocalRecord,
  ScheduleRecord,
  SyncCounts,
} from "@h4hkit/skippy-calendar-access-contract";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { DateTime, Effect, Schedule } from "effect";
import { calendars, eventMembers, syncSchedules } from "./schema";
import type { Assignment } from "./versions";

export type Database = EffectPgDatabase;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type Known = CalendarAccessError | CredentialsRevoked | EventReadOnly;
export const isKnown = (error: unknown): error is Known =>
  error instanceof CalendarAccessError ||
  error instanceof CredentialsRevoked ||
  error instanceof EventReadOnly;

/** Turns whatever failed below (the driver, mostly) into a `CalendarAccessError`; ours pass through. */
export const failing =
  (message: string) =>
  <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, Extract<E, Known> | CalendarAccessError, R> =>
    Effect.mapError(effect, (error) =>
      isKnown(error)
        ? (error as Extract<E, Known>)
        : new CalendarAccessError({ message, cause: error }),
    );

/** Two edits made from the same version both append after it: one fails on `previous_id`. */
export const isConflict = (error: unknown): boolean => {
  for (let current: unknown = error, depth = 0; current && depth < 8; depth++) {
    if (typeof current === "object" && current !== null) {
      if ("code" in current && current.code === "23505") return true;
      current = "cause" in current ? current.cause : undefined;
    } else return false;
  }
  return String(error).includes("duplicate key");
};
export const retryConflicts = Schedule.recurs(3);

/** How long digested landing batches are kept. */
export const keepLanding = { days: 7 } as const;

/** Rows inserted per statement. */
export const chunk = 500;
export const chunks = <A>(items: ReadonlyArray<A>) =>
  Array.from({ length: Math.ceil(items.length / chunk) }, (_, index) =>
    items.slice(index * chunk, (index + 1) * chunk),
  );

export const toDate = DateTime.toDateUtc;
export const fromDate = DateTime.fromDateUnsafe;

/** The cursor of a batch: each calendar's sync token after the fetch, by calendar id. */
export const readCursor = (cursor: string | null): Record<string, string> => {
  if (!cursor) return {};
  try {
    const value: unknown = JSON.parse(cursor);
    return typeof value === "object" && value !== null ? (value as Record<string, string>) : {};
  } catch {
    return {};
  }
};

/** Removing `x` also removes the occurrences of `x`: those whose id is `x#…`. */
export const removedBy = (removals: ReadonlySet<string>, providerEventId: string) => {
  if (removals.has(providerEventId)) return true;
  const hash = providerEventId.indexOf("#");
  return hash > 0 && removals.has(providerEventId.slice(0, hash));
};

export const insertMembers = (
  tx: Transaction,
  versionId: number,
  members: ReadonlyArray<Assignment>,
) =>
  members.length === 0
    ? Effect.void
    : Effect.asVoid(
        tx.insert(eventMembers).values(members.map((member) => ({ versionId, ...member }))),
      );

export const assignments = (memberIds: ReadonlyArray<number>): Array<Assignment> =>
  [...new Set(memberIds)].map((memberId) => ({ memberId, origin: "assigned" as const }));

export const localFields = (event: LocalRecord) => ({
  title: event.title,
  startsAt: toDate(event.start),
  endsAt: toDate(event.end),
  allDay: event.allDay,
  location: event.location ?? null,
  notes: event.notes ?? null,
});

export const toCalendarRecord = (row: typeof calendars.$inferSelect) =>
  new CalendarRecord({
    id: row.id,
    accountId: row.accountId,
    providerCalendarId: row.providerCalendarId,
    name: row.name,
    ...(row.color === null ? {} : { color: row.color }),
    selected: row.selected,
    gone: row.gone,
  });

export const toScheduleRecord = (row: typeof syncSchedules.$inferSelect) =>
  new ScheduleRecord({
    intervalMinutes: row.intervalMinutes,
    lookBackDays: row.lookBackDays,
    lookAheadDays: row.lookAheadDays,
    nextSyncAt: fromDate(row.nextSyncAt),
    ...(row.lastSyncedAt === null ? {} : { lastSyncedAt: fromDate(row.lastSyncedAt) }),
    ...(row.lastLanded === null || row.lastUpserted === null || row.lastRemoved === null
      ? {}
      : {
          lastSync: new SyncCounts({
            landed: row.lastLanded,
            upserted: row.lastUpserted,
            removed: row.lastRemoved,
          }),
        }),
    ...(row.lastFailedAt === null ? {} : { lastFailedAt: fromDate(row.lastFailedAt) }),
    ...(row.lastFailure === null ? {} : { lastFailure: row.lastFailure }),
  });
