import { EventRecord, VersionRecord } from "@h4hkit/skippy-calendar-access-contract";
import { DateTime } from "effect";
import type { calendarEvents } from "./schema";

/** One stored version of an event. */
export type VersionRow = typeof calendarEvents.$inferSelect;

/** A member an event version is assigned to, and why. */
export interface Assignment {
  readonly memberId: number;
  readonly origin: "owner" | "assigned";
}

/** A version with its members. */
export interface Version {
  readonly row: VersionRow;
  readonly members: ReadonlyArray<Assignment>;
}

/** The `providers` lookup, as seeded by UserAccess's migration. */
export const providerIds = { local: 1, google: 2, apple: 3 } as const;
export type ProviderCode = keyof typeof providerIds;

export const providerCode = (id: number): ProviderCode =>
  id === providerIds.google ? "google" : id === providerIds.apple ? "apple" : "local";

/** The fields of an event that a version can change. */
export interface Fields {
  readonly title: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly allDay: boolean;
  readonly location: string | null;
  readonly notes: string | null;
  readonly deleted: boolean;
}

export const fieldsOf = (row: VersionRow): Fields => ({
  title: row.title,
  startsAt: row.startsAt,
  endsAt: row.endsAt,
  allDay: row.allDay,
  location: row.location,
  notes: row.notes,
  deleted: row.deleted,
});

const memberIds = (members: ReadonlyArray<Assignment>) =>
  members.map((member) => member.memberId).sort((a, b) => a - b);

const sameMembers = (a: ReadonlyArray<Assignment>, b: ReadonlyArray<Assignment>) => {
  const left = a.map((m) => `${m.memberId}:${m.origin}`).sort();
  const right = b.map((m) => `${m.memberId}:${m.origin}`).sort();
  return left.length === right.length && left.every((each, index) => each === right[index]);
};

const sameValue = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;

/** Whether `fields` and `members` would change anything about the version `current`. */
export const unchanged = (
  current: Version,
  fields: Fields,
  members: ReadonlyArray<Assignment>,
): boolean =>
  (Object.keys(fields) as Array<keyof Fields>).every((key) =>
    sameValue(current.row[key], fields[key]),
  ) && sameMembers(current.members, members);

const fieldNames: Record<keyof Fields, string> = {
  title: "title",
  startsAt: "start",
  endsAt: "end",
  allDay: "allDay",
  location: "location",
  notes: "notes",
  deleted: "deleted",
};

const shown = (value: unknown) =>
  value instanceof Date ? value.toISOString() : value === null ? undefined : value;

/** What changed from `before` to `after`: every field that differs, and the members. */
export const changesBetween = (before: Version | undefined, after: Version) => {
  const changes: Array<{ field: string; before?: unknown; after?: unknown }> = [];
  for (const key of Object.keys(fieldNames) as Array<keyof Fields>) {
    const from = before?.row[key];
    const to = after.row[key];
    if (before && sameValue(from, to)) continue;
    // A new event lists what it was created with; a deleted flag that is false says nothing.
    if (!before && (to === null || (key === "deleted" && to === false))) continue;
    const change: { field: string; before?: unknown; after?: unknown } = {
      field: fieldNames[key],
    };
    const was = before ? shown(from) : undefined;
    const now = shown(to);
    if (was !== undefined) change.before = was;
    if (now !== undefined) change.after = now;
    changes.push(change);
  }
  const was = before ? memberIds(before.members) : [];
  const now = memberIds(after.members);
  if (was.join() !== now.join()) changes.push({ field: "members", before: was, after: now });
  return changes;
};

/** The contract's view of an event: its latest version, and its history when asked for. */
export const toRecord = (latest: Version, history?: ReadonlyArray<Version>): EventRecord => {
  const { row } = latest;
  const location = row.location ?? undefined;
  const notes = row.notes ?? undefined;
  const accountId = row.accountId ?? undefined;
  const createdBy = row.createdBy ?? undefined;
  const updatedBy = row.updatedBy ?? undefined;
  return new EventRecord({
    id: row.rootEventId,
    version: row.version,
    provider: providerCode(row.providerId),
    ...(accountId === undefined ? {} : { accountId }),
    title: row.title,
    start: DateTime.fromDateUnsafe(row.startsAt),
    end: DateTime.fromDateUnsafe(row.endsAt),
    allDay: row.allDay,
    ...(location === undefined ? {} : { location }),
    ...(notes === undefined ? {} : { notes }),
    members: memberIds(latest.members),
    ownerId: row.ownerId,
    deleted: row.deleted,
    createdAt: DateTime.fromDateUnsafe(row.createdAt),
    ...(createdBy === undefined ? {} : { createdBy }),
    updatedAt: DateTime.fromDateUnsafe(row.updatedAt),
    ...(updatedBy === undefined ? {} : { updatedBy }),
    ...(history
      ? {
          history: history.map((version, index) => {
            const by = version.row.updatedBy ?? undefined;
            return new VersionRecord({
              version: version.row.version,
              updatedAt: DateTime.fromDateUnsafe(version.row.updatedAt),
              ...(by === undefined ? {} : { updatedBy: by }),
              changes: changesBetween(history[index - 1], version),
            });
          }),
        }
      : {}),
  });
};
