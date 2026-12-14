import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { Effect } from "effect";
import { CalendarAccessError } from "@h4hkit/skippy-calendar-access-contract";
import { calendarEvents, eventMembers } from "./schema";
import { chunks, type Database, insertMembers, type Transaction } from "./shared";
import { type Assignment, type Fields, fieldsOf, type Version, type VersionRow } from "./versions";

/**
 * The calendar's storage that every service of the module shares: the database, and the events'
 * versions (the edit log). Each service has a store of its own; it holds nothing but the database
 * handle. Private to the package.
 */
export class CalendarStore {
  constructor(readonly db: EffectPgDatabase) {}

  /** Appends a deleted version of every live event in a calendar. */
  removeCalendarEvents(tx: Transaction, calendarId: number, actorId: number | null, now: Date) {
    return Effect.gen({ self: this }, function* () {
      const live = yield* this.latest(tx, eq(calendarEvents.calendarId, calendarId));
      for (const current of live) {
        if (current.row.deleted) continue;
        yield* this.append(
          tx,
          current,
          { ...fieldsOf(current.row), deleted: true },
          current.members,
          actorId,
          now,
        );
      }
    });
  }

  /** The latest version of each event matching `where` (a filter on what every version shares). */
  latest(q: Database | Transaction, where: ReturnType<typeof and>) {
    return Effect.gen({ self: this }, function* () {
      const rows: Array<VersionRow> = yield* (q as Database)
        .selectDistinctOn([calendarEvents.rootEventId])
        .from(calendarEvents)
        .where(where)
        .orderBy(calendarEvents.rootEventId, desc(calendarEvents.version));
      return yield* this.withMembers(q, rows);
    });
  }

  /** Every version of the events matching `where`, oldest first. */
  versions(q: Database | Transaction, where: ReturnType<typeof and>) {
    return Effect.gen({ self: this }, function* () {
      const rows: Array<VersionRow> = yield* (q as Database)
        .select()
        .from(calendarEvents)
        .where(where)
        .orderBy(calendarEvents.rootEventId, asc(calendarEvents.version));
      return yield* this.withMembers(q, rows);
    });
  }

  withMembers(q: Database | Transaction, rows: ReadonlyArray<VersionRow>) {
    return Effect.gen(function* () {
      if (rows.length === 0) return [] as Array<Version>;
      const members: Array<{ versionId: number; memberId: number; origin: "owner" | "assigned" }> =
        [];
      for (const part of chunks(rows.map((row) => row.id))) {
        members.push(
          ...(yield* (q as Database)
            .select()
            .from(eventMembers)
            .where(inArray(eventMembers.versionId, part))),
        );
      }
      return rows.map((row) => ({
        row,
        members: members
          .filter((member) => member.versionId === row.id)
          .map(({ memberId, origin }) => ({ memberId, origin })),
      }));
    });
  }

  /** Version 1 of a new event: its id is reserved first, and is also its root's. */
  insertRoot(
    tx: Transaction,
    values: Omit<
      typeof calendarEvents.$inferInsert,
      "id" | "rootEventId" | "version" | "previousId"
    >,
    members: ReadonlyArray<Assignment>,
    actorId: number | null,
    now: Date,
  ) {
    return Effect.gen(function* () {
      const [reserved] = yield* tx.execute<{ id: string | number }>(
        sql`select nextval(pg_get_serial_sequence('calendar.calendar_events', 'id')) as id`,
        "objects",
      );
      const id = Number(reserved?.id);
      const [row] = yield* tx
        .insert(calendarEvents)
        .values({
          ...values,
          id,
          rootEventId: id,
          version: 1,
          previousId: null,
          createdAt: now,
          createdBy: actorId,
          updatedAt: now,
          updatedBy: actorId,
        })
        .returning();
      if (!row) return yield* new CalendarAccessError({ message: "The event was not stored." });
      yield* insertMembers(tx, row.id, members);
      return { row, members } satisfies Version;
    });
  }

  /** A version after `current`, with `fields` and `members`, made by `actorId` (null: a sync). */
  append(
    tx: Transaction,
    current: Version,
    fields: Fields,
    members: ReadonlyArray<Assignment>,
    actorId: number | null,
    now: Date,
  ) {
    return Effect.gen(function* () {
      const { id: _id, ...kept } = current.row;
      const [row] = yield* tx
        .insert(calendarEvents)
        .values({
          ...kept,
          ...fields,
          version: current.row.version + 1,
          previousId: current.row.id,
          updatedAt: now,
          updatedBy: actorId,
        })
        .returning();
      if (!row) return yield* new CalendarAccessError({ message: "The event was not stored." });
      yield* insertMembers(tx, row.id, members);
      return { row, members } satisfies Version;
    });
  }
}
