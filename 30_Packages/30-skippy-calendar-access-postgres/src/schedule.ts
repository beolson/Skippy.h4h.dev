import {
  AccountCalendarsRecord,
  CalendarAccessSchedule,
  DueRecord,
  type SetupRecord,
  type SyncCounts,
} from "@h4hkit/skippy-calendar-access-contract";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { type Context, DateTime, Effect } from "effect";
import { withMigrationsFolder } from "./migrations";
import {
  calendarEvents,
  calendars,
  eventMembers,
  landingBatches,
  landingEvents,
  syncSchedules,
} from "./schema";
import { failing, fromDate, toCalendarRecord, toDate, toScheduleRecord } from "./shared";
import { CalendarStore } from "./store";
import { fieldsOf, providerIds } from "./versions";

/**
 * Each account's calendars and sync schedule, the same for every provider, and removing what an
 * account or a member brought in. It migrates the module's tables.
 */
class CalendarSchedule
  extends ResourceAccess.Base(CalendarAccessSchedule)
  implements Context.Service.Shape<typeof CalendarAccessSchedule>
{
  constructor(private readonly store: CalendarStore) {
    super();
  }

  private get db() {
    return this.store.db;
  }

  migrate() {
    return withMigrationsFolder((migrationsFolder) =>
      migrate(this.db, { migrationsFolder, migrationsSchema: "calendar" }),
    ).pipe(
      Effect.asVoid,
      failing("The calendar could not be migrated."),
      Effect.withSpan("CalendarAccessSchedule.migrate"),
    );
  }

  calendars(accountIds: ReadonlyArray<number>) {
    return Effect.gen({ self: this }, function* () {
      if (accountIds.length === 0) return [];
      const ids = [...accountIds];
      const rows = yield* this.db
        .select()
        .from(calendars)
        .where(inArray(calendars.accountId, ids))
        .orderBy(asc(calendars.name));
      const schedules = yield* this.db
        .select()
        .from(syncSchedules)
        .where(inArray(syncSchedules.accountId, ids));
      return ids.map((accountId) => {
        const schedule = schedules.find((each) => each.accountId === accountId);
        return new AccountCalendarsRecord({
          accountId,
          calendars: rows.filter((row) => row.accountId === accountId).map(toCalendarRecord),
          ...(schedule ? { schedule: toScheduleRecord(schedule) } : {}),
        });
      });
    }).pipe(
      failing("The calendars could not be read."),
      Effect.withSpan("CalendarAccessSchedule.calendars"),
    );
  }

  configure(actorId: number, accountId: number, setup: SetupRecord) {
    return Effect.gen({ self: this }, function* () {
      const now = toDate(yield* DateTime.now);
      const chosen = new Set(setup.calendarIds);
      yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const existing = yield* tx
            .select()
            .from(calendars)
            .where(eq(calendars.accountId, accountId));
          for (const calendar of existing) {
            const selected = chosen.has(calendar.id) && !calendar.gone;
            if (selected === calendar.selected) continue;
            yield* tx
              .update(calendars)
              .set({ selected, updatedAt: now, updatedBy: actorId })
              .where(eq(calendars.id, calendar.id));
            // Deselected: its events are removed, like an unlinked account's.
            if (!selected) yield* this.store.removeCalendarEvents(tx, calendar.id, actorId, now);
          }
          const settings = {
            intervalMinutes: setup.intervalMinutes,
            lookBackDays: setup.lookBackDays,
            lookAheadDays: setup.lookAheadDays,
          };
          // The first time, the account is due now; a changed window makes the next ingest a full pull.
          yield* tx
            .insert(syncSchedules)
            .values({
              accountId,
              ...settings,
              nextSyncAt: now,
              createdBy: actorId,
              updatedBy: actorId,
            })
            .onConflictDoUpdate({
              target: syncSchedules.accountId,
              set: { ...settings, updatedAt: now, updatedBy: actorId },
            });
        }),
      );
      const [record] = yield* this.calendars([accountId]);
      return record ?? new AccountCalendarsRecord({ accountId, calendars: [] });
    }).pipe(
      failing("The account's calendars could not be configured."),
      Effect.withSpan("CalendarAccessSchedule.configure"),
    );
  }

  requestSync(accountId: number) {
    return Effect.gen({ self: this }, function* () {
      const now = toDate(yield* DateTime.now);
      yield* this.db
        .update(syncSchedules)
        .set({ nextSyncAt: now, updatedAt: now })
        .where(eq(syncSchedules.accountId, accountId));
    }).pipe(
      failing("The sync could not be requested."),
      Effect.withSpan("CalendarAccessSchedule.requestSync"),
    );
  }

  claimDue(now: DateTime.Utc, limit: number) {
    return Effect.gen({ self: this }, function* () {
      const at = toDate(now);
      // Moves each claimed schedule forward in the same statement, so overlapping claims (or
      // several workers) never claim the same sync twice.
      const rows = yield* this.db.execute<{ account_id: string | number; due_at: Date | string }>(
        sql`with due as (
              select ${syncSchedules.accountId} as account_id, ${syncSchedules.nextSyncAt} as due_at
              from ${syncSchedules}
              where ${syncSchedules.nextSyncAt} <= ${at}
              order by ${syncSchedules.nextSyncAt}
              limit ${limit}
              for update skip locked
            )
            update ${syncSchedules} as s
            set next_sync_at = ${at}::timestamptz + make_interval(mins => s.interval_minutes)
            from due
            where s.account_id = due.account_id
            returning due.account_id, due.due_at`,
        "objects",
      );
      return rows.map(
        (row) =>
          new DueRecord({
            accountId: Number(row.account_id),
            dueAt: fromDate(new Date(row.due_at)),
          }),
      );
    }).pipe(
      failing("The due syncs could not be claimed."),
      Effect.withSpan("CalendarAccessSchedule.claimDue"),
    );
  }

  recordSync(accountId: number, at: DateTime.Utc, counts: SyncCounts) {
    return this.db
      .update(syncSchedules)
      .set({
        lastSyncedAt: toDate(at),
        lastLanded: counts.landed,
        lastUpserted: counts.upserted,
        lastRemoved: counts.removed,
        lastFailedAt: null,
        lastFailure: null,
        updatedAt: toDate(at),
      })
      .where(eq(syncSchedules.accountId, accountId))
      .pipe(
        Effect.asVoid,
        failing("The sync could not be recorded."),
        Effect.withSpan("CalendarAccessSchedule.recordSync"),
      );
  }

  recordSyncFailure(accountId: number, at: DateTime.Utc, reason: string) {
    return this.db
      .update(syncSchedules)
      .set({ lastFailedAt: toDate(at), lastFailure: reason, updatedAt: toDate(at) })
      .where(eq(syncSchedules.accountId, accountId))
      .pipe(
        Effect.asVoid,
        failing("The failed sync could not be recorded."),
        Effect.withSpan("CalendarAccessSchedule.recordSyncFailure"),
      );
  }

  removeAccount(accountId: number) {
    return this.db
      .transaction((tx) =>
        Effect.gen(function* () {
          // The lock ingest and digest take: never while either runs, and a sync that waits for
          // this one finds no schedule, so it lands nothing.
          yield* tx.execute(sql`select pg_advisory_xact_lock(${accountId}::bigint)`);
          const versions = tx
            .select({ id: calendarEvents.id })
            .from(calendarEvents)
            .where(eq(calendarEvents.accountId, accountId));
          yield* tx.delete(eventMembers).where(inArray(eventMembers.versionId, versions));
          // One statement: the versions refer to each other, and are checked at its end.
          yield* tx.delete(calendarEvents).where(eq(calendarEvents.accountId, accountId));
          const batches = tx
            .select({ id: landingBatches.id })
            .from(landingBatches)
            .where(eq(landingBatches.accountId, accountId));
          yield* tx.delete(landingEvents).where(inArray(landingEvents.batchId, batches));
          yield* tx.delete(landingBatches).where(eq(landingBatches.accountId, accountId));
          yield* tx.delete(syncSchedules).where(eq(syncSchedules.accountId, accountId));
          yield* tx.delete(calendars).where(eq(calendars.accountId, accountId));
        }),
      )
      .pipe(
        failing("The account's calendar data could not be removed."),
        Effect.withSpan("CalendarAccessSchedule.removeAccount"),
      );
  }

  /**
   * A removed member's tags: each live event they are assigned to gets a new version without them.
   * A native event left with no one is deleted instead, as a new version, so its history can bring
   * it back. Synced events the member owns are removeAccount's. Safe to repeat.
   */
  removeMember(memberId: number) {
    return Effect.gen({ self: this }, function* () {
      const now = toDate(yield* DateTime.now);
      yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const tagged = tx
            .selectDistinct({ id: calendarEvents.rootEventId })
            .from(calendarEvents)
            .innerJoin(eventMembers, eq(eventMembers.versionId, calendarEvents.id))
            .where(eq(eventMembers.memberId, memberId));
          const live = yield* this.store.latest(tx, inArray(calendarEvents.rootEventId, tagged));
          for (const current of live) {
            if (current.row.deleted) continue;
            const mine = current.members.find((member) => member.memberId === memberId);
            if (!mine || mine.origin === "owner") {
              // A synced event they own goes with its account; a native one they made stays theirs
              // in its history, and leaves the calendar only if no one else is on it.
              if (!mine || current.row.providerId !== providerIds.local) continue;
            }
            const others = current.members.filter((member) => member.memberId !== memberId);
            const fields = fieldsOf(current.row);
            yield* current.row.providerId === providerIds.local && others.length === 0
              ? this.store.append(
                  tx,
                  current,
                  { ...fields, deleted: true },
                  current.members,
                  null,
                  now,
                )
              : this.store.append(tx, current, fields, others, null, now);
          }
        }),
      );
    }).pipe(
      failing("The member's tags could not be removed."),
      Effect.withSpan("CalendarAccessSchedule.removeMember"),
    );
  }
}

/** The calendar's schedule, in Postgres. */
export const CalendarAccessSchedulePostgres = ResourceAccess.layer(
  CalendarAccessSchedule,
  Effect.map(DatabaseUtility, ({ drizzle }) => new CalendarSchedule(new CalendarStore(drizzle))),
);
