import {
  AccountCalendarsRecord,
  CalendarAccess,
  CalendarAccessError,
  CalendarRecord,
  CredentialsRevoked,
  DigestResult,
  type DiscoverRequest,
  DueRecord,
  EventReadOnly,
  type EventRecord,
  type IngestRequest,
  IngestResult,
  type LocalRecord,
  type QueryRecord,
  ScheduleRecord,
  SyncCounts,
  type SetupRecord,
} from "@h4hkit/skippy-calendar-access-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { type Context, DateTime, Effect, Option, Schedule } from "effect";
import type * as Hooks from "./hooks";
import { withMigrationsFolder } from "./migrations";
import {
  calendarEvents,
  calendars,
  eventMembers,
  landingBatches,
  landingEvents,
  syncSchedules,
} from "./schema";
import {
  type Assignment,
  type Fields,
  fieldsOf,
  providerIds,
  toRecord,
  unchanged,
  type Version,
  type VersionRow,
} from "./versions";

type Database = EffectPgDatabase;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

type Known = CalendarAccessError | CredentialsRevoked | EventReadOnly;
const isKnown = (error: unknown): error is Known =>
  error instanceof CalendarAccessError ||
  error instanceof CredentialsRevoked ||
  error instanceof EventReadOnly;

/** Turns whatever failed below (the driver, mostly) into a `CalendarAccessError`; ours pass through. */
const failing =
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
const isConflict = (error: unknown): boolean => {
  for (let current: unknown = error, depth = 0; current && depth < 8; depth++) {
    if (typeof current === "object" && current !== null) {
      if ("code" in current && current.code === "23505") return true;
      current = "cause" in current ? current.cause : undefined;
    } else return false;
  }
  return String(error).includes("duplicate key");
};
const retryConflicts = Schedule.recurs(3);

/** How long digested landing batches are kept. */
const keepLanding = { days: 7 } as const;

/** Rows inserted per statement. */
const chunk = 500;
const chunks = <A>(items: ReadonlyArray<A>) =>
  Array.from({ length: Math.ceil(items.length / chunk) }, (_, index) =>
    items.slice(index * chunk, (index + 1) * chunk),
  );

const toDate = DateTime.toDateUtc;
const fromDate = DateTime.fromDateUnsafe;

/** The cursor of a batch: each calendar's sync token after the fetch, by calendar id. */
const readCursor = (cursor: string | null): Record<string, string> => {
  if (!cursor) return {};
  try {
    const value: unknown = JSON.parse(cursor);
    return typeof value === "object" && value !== null ? (value as Record<string, string>) : {};
  } catch {
    return {};
  }
};

/** Removing `x` also removes the occurrences of `x`: those whose id is `x#…`. */
const removedBy = (removals: ReadonlySet<string>, providerEventId: string) => {
  if (removals.has(providerEventId)) return true;
  const hash = providerEventId.indexOf("#");
  return hash > 0 && removals.has(providerEventId.slice(0, hash));
};

/**
 * What every provider shares: the Postgres tables and their migration, the events and their
 * versions, the landing tables and the digest rules. Subclasses fill in the hooks: listing
 * calendars, fetching raw changes, and parsing one raw change.
 */
export abstract class CalendarAccessBase
  extends ResourceAccess.Base(CalendarAccess)
  implements Context.Service.Shape<typeof CalendarAccess>
{
  constructor(protected readonly db: EffectPgDatabase) {
    super();
  }

  /** The provider this subclass reads. */
  protected abstract readonly provider: "google" | "apple";

  /** The account's calendars at the provider. */
  protected abstract listCalendars(
    login: CalendarAccessBase.Login,
  ): Effect.Effect<
    ReadonlyArray<CalendarAccessBase.ProviderCalendar>,
    CalendarAccessBase.HookError
  >;
  /** Every change in one calendar since a cursor, or the whole window without one. */
  protected abstract fetchChanges(
    request: CalendarAccessBase.FetchRequest,
  ): Effect.Effect<CalendarAccessBase.FetchResult, CalendarAccessBase.HookError>;
  /** One raw landing row, as a provider-neutral event. */
  protected abstract parse(row: CalendarAccessBase.LandingRow): CalendarAccessBase.Parsed;

  // ------------------------------------------------------------------------------ migrations

  migrate() {
    return withMigrationsFolder((migrationsFolder) =>
      migrate(this.db, { migrationsFolder, migrationsSchema: "calendar" }),
    ).pipe(
      Effect.asVoid,
      failing("The calendar could not be migrated."),
      Effect.withSpan("CalendarAccess.migrate"),
    );
  }

  // ------------------------------------------------------------------------------- calendars

  discover(request: DiscoverRequest) {
    return Effect.gen({ self: this }, function* () {
      const found = yield* this.listCalendars({ login: request.login, secret: request.secret });
      const now = toDate(yield* DateTime.now);
      yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const existing = yield* tx
            .select()
            .from(calendars)
            .where(eq(calendars.accountId, request.accountId));
          const seen = new Set(found.map((calendar) => calendar.providerCalendarId));
          for (const calendar of found) {
            yield* tx
              .insert(calendars)
              .values({
                accountId: request.accountId,
                providerCalendarId: calendar.providerCalendarId,
                name: calendar.name,
                color: calendar.color ?? null,
                selected: false,
                gone: false,
              })
              .onConflictDoUpdate({
                target: [calendars.accountId, calendars.providerCalendarId],
                set: {
                  name: calendar.name,
                  color: calendar.color ?? null,
                  gone: false,
                  updatedAt: now,
                },
              });
          }
          // Gone from the provider: marked gone, and their events removed.
          const gone = existing.filter(
            (calendar) => !calendar.gone && !seen.has(calendar.providerCalendarId),
          );
          for (const calendar of gone) {
            yield* tx
              .update(calendars)
              .set({ gone: true, selected: false, updatedAt: now })
              .where(eq(calendars.id, calendar.id));
            yield* this.removeCalendarEvents(tx, calendar.id, null, now);
          }
        }),
      );
      const rows = yield* this.db
        .select()
        .from(calendars)
        .where(eq(calendars.accountId, request.accountId))
        .orderBy(asc(calendars.name));
      return rows.map(toCalendarRecord);
    }).pipe(
      failing("The account's calendars could not be discovered."),
      Effect.withSpan("CalendarAccess.discover"),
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
      Effect.withSpan("CalendarAccess.calendars"),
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
            if (!selected) yield* this.removeCalendarEvents(tx, calendar.id, actorId, now);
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
      Effect.withSpan("CalendarAccess.configure"),
    );
  }

  // -------------------------------------------------------------------------------- schedule

  claimDue(now: DateTime.Utc, limit: number) {
    return Effect.gen({ self: this }, function* () {
      const at = toDate(now);
      // Moves each claimed schedule forward in the same statement, so overlapping sweeps (or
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
      Effect.withSpan("CalendarAccess.claimDue"),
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
        Effect.withSpan("CalendarAccess.recordSync"),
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
        Effect.withSpan("CalendarAccess.recordSyncFailure"),
      );
  }

  // ---------------------------------------------------------------------------------- ingest

  ingest(request: IngestRequest) {
    return Effect.gen({ self: this }, function* () {
      const now = yield* DateTime.now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          // Syncs of one account never overlap: a second waits here for the first.
          yield* tx.execute(sql`select pg_advisory_xact_lock(${request.accountId}::bigint)`);

          const [already] = yield* tx
            .select()
            .from(landingBatches)
            .where(eq(landingBatches.syncId, request.syncId));
          if (already?.status === "digested") {
            const [count] = yield* tx
              .select({ landed: sql<number>`count(*)::int` })
              .from(landingEvents)
              .where(eq(landingEvents.batchId, already.id));
            return new IngestResult({
              batchId: already.id,
              landed: count?.landed ?? 0,
              full: already.full,
            });
          }

          const [schedule] = yield* tx
            .select()
            .from(syncSchedules)
            .where(eq(syncSchedules.accountId, request.accountId));
          const day = DateTime.startOf(now, "day");
          const from = DateTime.subtract(day, { days: schedule?.lookBackDays ?? 30 });
          const to = DateTime.add(day, { days: schedule?.lookAheadDays ?? 183 });

          const [last] = yield* tx
            .select()
            .from(landingBatches)
            .where(
              and(
                eq(landingBatches.accountId, request.accountId),
                sql`${landingBatches.syncId} <> ${request.syncId}`,
              ),
            )
            .orderBy(desc(landingBatches.id))
            .limit(1);
          const selected = yield* tx
            .select()
            .from(calendars)
            .where(
              and(
                eq(calendars.accountId, request.accountId),
                eq(calendars.selected, true),
                eq(calendars.gone, false),
              ),
            );
          const tokens = readCursor(last?.cursor ?? null);
          const sameWindow =
            last !== undefined &&
            last.windowFrom.getTime() === toDate(from).getTime() &&
            last.windowTo.getTime() === toDate(to).getTime();
          // One full pull covers every calendar, so digest can tell what is gone.
          let full =
            !sameWindow || selected.some((calendar) => tokens[String(calendar.id)] === undefined);

          const fetchAll = (fullPull: boolean) =>
            Effect.forEach(selected, (calendar) =>
              Effect.map(
                this.fetchChanges({
                  login: request.login,
                  secret: request.secret,
                  providerCalendarId: calendar.providerCalendarId,
                  cursor: fullPull ? undefined : tokens[String(calendar.id)],
                  from,
                  to,
                }),
                (result) => ({ calendar, result }),
              ),
            );
          let fetched = yield* fetchAll(full);
          if (!full && fetched.some(({ result }) => result.full)) {
            // A calendar's cursor was rejected: pull them all again, in full.
            full = true;
            fetched = yield* fetchAll(true);
          }

          const cursor: Record<string, string> = {};
          const rows = new Map<string, typeof landingEvents.$inferInsert>();
          for (const { calendar, result } of fetched) {
            if (result.cursor !== undefined) cursor[String(calendar.id)] = result.cursor;
            for (const change of result.changes) {
              // The last word on an event wins, if a provider repeats it.
              rows.set(`${calendar.id}\u0000${change.providerEventId}`, {
                batchId: 0,
                calendarId: calendar.id,
                providerEventId: change.providerEventId,
                change: change.change,
                payload: change.payload ?? null,
              });
            }
          }

          // A retried ingest replaces its earlier attempt.
          if (already) {
            yield* tx.delete(landingEvents).where(eq(landingEvents.batchId, already.id));
            yield* tx.delete(landingBatches).where(eq(landingBatches.id, already.id));
          }
          const [batch] = yield* tx
            .insert(landingBatches)
            .values({
              syncId: request.syncId,
              accountId: request.accountId,
              memberId: request.memberId,
              providerId: providerIds[this.provider],
              login: request.login,
              full,
              windowFrom: toDate(from),
              windowTo: toDate(to),
              cursor: JSON.stringify(cursor),
              status: "ingested",
              ingestedAt: toDate(now),
            })
            .returning({ id: landingBatches.id });
          if (!batch)
            return yield* new CalendarAccessError({ message: "The batch was not stored." });
          for (const part of chunks([...rows.values()])) {
            yield* tx
              .insert(landingEvents)
              .values(part.map((row) => ({ ...row, batchId: batch.id })));
          }
          return new IngestResult({ batchId: batch.id, landed: rows.size, full });
        }),
      );
    }).pipe(
      failing("The account's changes could not be ingested."),
      Effect.withSpan("CalendarAccess.ingest", { attributes: { accountId: request.accountId } }),
    );
  }

  // ---------------------------------------------------------------------------------- digest

  digest(batchId: number) {
    return Effect.gen({ self: this }, function* () {
      const now = toDate(yield* DateTime.now);
      const result = yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const [batch] = yield* tx
            .select()
            .from(landingBatches)
            .where(eq(landingBatches.id, batchId));
          if (!batch) return new DigestResult({ upserted: 0, removed: 0, skipped: 0 });
          yield* tx.execute(sql`select pg_advisory_xact_lock(${batch.accountId}::bigint)`);
          if (batch.status === "digested") return yield* this.digestedCounts(tx, batchId);

          const rows = yield* tx
            .select()
            .from(landingEvents)
            .where(eq(landingEvents.batchId, batchId));
          const existing = yield* this.latest(tx, eq(calendarEvents.accountId, batch.accountId));
          const byKey = new Map(
            existing.map((version) => [
              `${version.row.calendarId}\u0000${version.row.providerEventId}`,
              version,
            ]),
          );

          const applied = new Map<
            string,
            { calendarId: number; providerEventId: string; fields: Fields }
          >();
          const removals = new Map<number, Set<string>>();
          const outcomes: Array<{
            id: number;
            outcome: "applied" | "skipped";
            reason: string | null;
          }> = [];
          let skipped = 0;
          const remove = (calendarId: number, providerEventId: string) => {
            const set = removals.get(calendarId) ?? new Set<string>();
            set.add(providerEventId);
            removals.set(calendarId, set);
          };

          for (const row of rows) {
            if (row.change === "removed" || row.payload === null) {
              remove(row.calendarId, row.providerEventId);
              outcomes.push({ id: row.id, outcome: "applied", reason: null });
              continue;
            }
            const parsed = this.parse({
              providerEventId: row.providerEventId,
              payload: row.payload,
              login: batch.login,
            });
            const skip = (reason: string, removes: boolean) => {
              if (removes) remove(row.calendarId, row.providerEventId);
              outcomes.push({ id: row.id, outcome: "skipped", reason });
              skipped++;
            };
            if (parsed._tag === "unparseable") {
              skip(`unparseable: ${parsed.reason}`, false);
              continue;
            }
            if (parsed._tag === "cancelled") {
              skip("cancelled", true);
              continue;
            }
            if (parsed.declined) {
              skip("declined", true);
              continue;
            }
            const startsAt = toDate(parsed.start);
            const endsAt = toDate(parsed.end);
            if (endsAt <= batch.windowFrom || startsAt >= batch.windowTo) {
              skip("outside the window", true);
              continue;
            }
            applied.set(`${row.calendarId}\u0000${row.providerEventId}`, {
              calendarId: row.calendarId,
              providerEventId: row.providerEventId,
              fields: {
                title: parsed.title,
                startsAt,
                endsAt,
                allDay: parsed.allDay,
                location: parsed.location ?? null,
                notes: parsed.notes ?? null,
                deleted: false,
              },
            });
            outcomes.push({ id: row.id, outcome: "applied", reason: null });
          }

          let upserted = 0;
          let removed = 0;
          for (const [key, change] of applied) {
            const current = byKey.get(key);
            const assigned = (current?.members ?? []).filter(
              (member) => member.origin === "assigned",
            );
            const members: Array<Assignment> = [
              { memberId: batch.memberId, origin: "owner" },
              ...assigned.filter((member) => member.memberId !== batch.memberId),
            ];
            if (current) {
              if (unchanged(current, change.fields, members)) continue;
              yield* this.append(tx, current, change.fields, members, null, now);
            } else {
              yield* this.insertRoot(
                tx,
                {
                  providerId: batch.providerId,
                  accountId: batch.accountId,
                  ownerId: batch.memberId,
                  calendarId: change.calendarId,
                  providerEventId: change.providerEventId,
                  ...change.fields,
                },
                members,
                null,
                now,
              );
            }
            upserted++;
          }

          // Removed upstream, or, on a full pull, missing from it.
          for (const [key, current] of byKey) {
            if (current.row.deleted || applied.has(key)) continue;
            const calendarId = current.row.calendarId ?? 0;
            const id = current.row.providerEventId ?? "";
            const gone = batch.full || removedBy(removals.get(calendarId) ?? new Set<string>(), id);
            if (!gone) continue;
            yield* this.append(
              tx,
              current,
              { ...fieldsOf(current.row), deleted: true },
              current.members,
              null,
              now,
            );
            removed++;
          }

          for (const outcome of ["applied", "skipped"] as const) {
            const byReason = new Map<string | null, Array<number>>();
            for (const each of outcomes.filter((o) => o.outcome === outcome)) {
              byReason.set(each.reason, [...(byReason.get(each.reason) ?? []), each.id]);
            }
            for (const [reason, ids] of byReason) {
              for (const part of chunks(ids)) {
                yield* tx
                  .update(landingEvents)
                  .set({ outcome, reason })
                  .where(inArray(landingEvents.id, part));
              }
            }
          }
          yield* tx
            .update(landingBatches)
            .set({ status: "digested", digestedAt: now })
            .where(eq(landingBatches.id, batchId));
          return new DigestResult({ upserted, removed, skipped });
        }),
      );
      yield* this.pruneLanding(now);
      return result;
    }).pipe(
      failing("The landed changes could not be digested."),
      Effect.withSpan("CalendarAccess.digest", { attributes: { batchId } }),
    );
  }

  private digestedCounts(tx: Transaction, batchId: number) {
    return Effect.map(
      tx
        .select({
          outcome: landingEvents.outcome,
          change: landingEvents.change,
          n: sql<number>`count(*)::int`,
        })
        .from(landingEvents)
        .where(eq(landingEvents.batchId, batchId))
        .groupBy(landingEvents.outcome, landingEvents.change),
      (rows) => {
        const count = (match: (row: (typeof rows)[number]) => boolean) =>
          rows.filter(match).reduce((sum, row) => sum + row.n, 0);
        return new DigestResult({
          upserted: count((row) => row.outcome === "applied" && row.change === "upserted"),
          removed: count((row) => row.outcome === "applied" && row.change === "removed"),
          skipped: count((row) => row.outcome === "skipped"),
        });
      },
    );
  }

  /** Digested batches older than a week go, with their rows. */
  private pruneLanding(now: Date) {
    const before = new Date(now.getTime() - keepLanding.days * 24 * 60 * 60 * 1000);
    return this.db.transaction((tx) =>
      Effect.gen(function* () {
        const old = tx
          .select({ id: landingBatches.id })
          .from(landingBatches)
          .where(and(eq(landingBatches.status, "digested"), lt(landingBatches.digestedAt, before)));
        yield* tx.delete(landingEvents).where(inArray(landingEvents.batchId, old));
        yield* tx
          .delete(landingBatches)
          .where(and(eq(landingBatches.status, "digested"), lt(landingBatches.digestedAt, before)));
      }),
    );
  }

  // ----------------------------------------------------------------------------- removing

  removeAccount(accountId: number) {
    return this.db
      .transaction((tx) =>
        Effect.gen(function* () {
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
        Effect.withSpan("CalendarAccess.removeAccount"),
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
          const live = yield* this.latest(tx, inArray(calendarEvents.rootEventId, tagged));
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
              ? this.append(tx, current, { ...fields, deleted: true }, current.members, null, now)
              : this.append(tx, current, fields, others, null, now);
          }
        }),
      );
    }).pipe(
      failing("The member's tags could not be removed."),
      Effect.withSpan("CalendarAccess.removeMember"),
    );
  }

  /** Appends a deleted version of every live event in a calendar. */
  private removeCalendarEvents(
    tx: Transaction,
    calendarId: number,
    actorId: number | null,
    now: Date,
  ) {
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

  // ---------------------------------------------------------------------------------- events

  events(query: QueryRecord) {
    return Effect.gen({ self: this }, function* () {
      if (!query.ids && !query.range) return [];
      if (query.ids?.length === 0) return [];
      const filters = [
        query.ids ? inArray(calendarEvents.rootEventId, [...query.ids]) : undefined,
        query.providers
          ? inArray(
              calendarEvents.providerId,
              query.providers.map((code) => providerIds[code]),
            )
          : undefined,
      ].filter((each) => each !== undefined);
      let found = yield* this.latest(this.db, filters.length > 0 ? and(...filters) : undefined);
      // Filter the latest versions, never the versions: an older one may be in the range when the
      // event has since moved out of it.
      if (!query.deleted) found = found.filter((version) => !version.row.deleted);
      if (query.range) {
        const from = toDate(query.range.from);
        const to = toDate(query.range.to);
        found = found.filter((version) => version.row.endsAt > from && version.row.startsAt < to);
      }
      if (query.memberIds) {
        const wanted = new Set(query.memberIds);
        found = found.filter((version) =>
          version.members.some((member) => wanted.has(member.memberId)),
        );
      }
      found.sort(
        (a, b) =>
          a.row.startsAt.getTime() - b.row.startsAt.getTime() ||
          a.row.rootEventId - b.row.rootEventId,
      );
      if (!query.history) return found.map((version) => toRecord(version));
      const all = yield* this.versions(
        this.db,
        inArray(
          calendarEvents.rootEventId,
          found.map((version) => version.row.rootEventId),
        ),
      );
      return found.map((version) =>
        toRecord(
          version,
          all.filter((each) => each.row.rootEventId === version.row.rootEventId),
        ),
      );
    }).pipe(failing("The events could not be read."), Effect.withSpan("CalendarAccess.events"));
  }

  createEvent(actorId: number, event: LocalRecord) {
    return Effect.gen({ self: this }, function* () {
      const now = toDate(yield* DateTime.now);
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const version = yield* this.insertRoot(
            tx,
            {
              providerId: providerIds.local,
              accountId: null,
              ownerId: actorId,
              calendarId: null,
              providerEventId: null,
              ...localFields(event),
              deleted: false,
            },
            assignments(event.members),
            actorId,
            now,
          );
          return toRecord(version);
        }),
      );
    }).pipe(
      failing("The event could not be created."),
      Effect.withSpan("CalendarAccess.createEvent"),
    );
  }

  updateEvent(actorId: number, eventId: number, event: LocalRecord) {
    return this.change(eventId, "update", (current) => {
      if (current.row.providerId !== providerIds.local) return new EventReadOnly({ id: eventId });
      return {
        fields: { ...localFields(event), deleted: current.row.deleted },
        members: assignments(event.members),
        actorId,
      };
    }).pipe(
      Effect.map(Option.map(([record]) => record)),
      Effect.withSpan("CalendarAccess.updateEvent"),
    );
  }

  deleteEvent(actorId: number, eventId: number) {
    return this.change(eventId, "delete", (current) => {
      if (current.row.providerId !== providerIds.local) return new EventReadOnly({ id: eventId });
      return {
        fields: { ...fieldsOf(current.row), deleted: true },
        members: current.members,
        actorId,
      };
    }).pipe(Effect.map(Option.isSome), Effect.withSpan("CalendarAccess.deleteEvent"));
  }

  restoreEvent(actorId: number, eventId: number) {
    return this.change(eventId, "restore", (current) =>
      // A synced event comes and goes with its provider; restoring it here changes nothing.
      current.row.providerId !== providerIds.local
        ? undefined
        : {
            fields: { ...fieldsOf(current.row), deleted: false },
            members: current.members,
            actorId,
          },
    ).pipe(
      Effect.map(Option.map(([record]) => record)),
      // It never refuses, so EventReadOnly can't happen here.
      Effect.catchTag("EventReadOnly", (error) => Effect.die(error)),
      Effect.withSpan("CalendarAccess.restoreEvent"),
    );
  }

  assignEvent(actorId: number, eventId: number, memberIds: ReadonlyArray<number>) {
    return this.change(eventId, "assign", (current) => {
      // On a synced event its owner stays; only the members assigned here change.
      const owner = current.members.filter((member) => member.origin === "owner");
      const owners = new Set(owner.map((member) => member.memberId));
      const members = [
        ...owner,
        ...assignments(memberIds).filter((member) => !owners.has(member.memberId)),
      ];
      return { fields: fieldsOf(current.row), members, actorId };
    }).pipe(
      Effect.map(Option.map(([record]) => record)),
      // It never refuses, so EventReadOnly can't happen here.
      Effect.catchTag("EventReadOnly", (error) => Effect.die(error)),
      Effect.withSpan("CalendarAccess.assignEvent"),
    );
  }

  /**
   * Appends a version after an event's latest, as `decide` says: the new fields and members, an
   * `EventReadOnly` to refuse, or nothing to leave it as it is. None when there is no such event.
   * Two changes made from the same version can't both land (`previous_id` is unique): the second
   * is retried from the new latest.
   */
  private change(
    eventId: number,
    what: string,
    decide: (
      current: Version,
    ) =>
      | { fields: Fields; members: ReadonlyArray<Assignment>; actorId: number }
      | EventReadOnly
      | undefined,
  ): Effect.Effect<
    Option.Option<readonly [EventRecord, boolean]>,
    CalendarAccessError | EventReadOnly
  > {
    return Effect.gen({ self: this }, function* () {
      const now = toDate(yield* DateTime.now);
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const [current] = yield* this.latest(tx, eq(calendarEvents.rootEventId, eventId));
          if (!current) return Option.none();
          const decision = decide(current);
          if (decision instanceof EventReadOnly) return yield* decision;
          if (!decision || unchanged(current, decision.fields, decision.members)) {
            return Option.some([toRecord(current), false] as const);
          }
          const next = yield* this.append(
            tx,
            current,
            decision.fields,
            decision.members,
            decision.actorId,
            now,
          );
          return Option.some([toRecord(next), true] as const);
        }),
      );
    }).pipe(
      Effect.retry({ schedule: retryConflicts, while: isConflict }),
      failing(`The event could not be changed (${what}).`),
    );
  }

  // ------------------------------------------------------------------------------- versions

  /** The latest version of each event matching `where` (a filter on what every version shares). */
  private latest(q: Database | Transaction, where: ReturnType<typeof and>) {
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
  private versions(q: Database | Transaction, where: ReturnType<typeof and>) {
    return Effect.gen({ self: this }, function* () {
      const rows: Array<VersionRow> = yield* (q as Database)
        .select()
        .from(calendarEvents)
        .where(where)
        .orderBy(calendarEvents.rootEventId, asc(calendarEvents.version));
      return yield* this.withMembers(q, rows);
    });
  }

  private withMembers(q: Database | Transaction, rows: ReadonlyArray<VersionRow>) {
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
  private insertRoot(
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
  private append(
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

const insertMembers = (tx: Transaction, versionId: number, members: ReadonlyArray<Assignment>) =>
  members.length === 0
    ? Effect.void
    : Effect.asVoid(
        tx.insert(eventMembers).values(members.map((member) => ({ versionId, ...member }))),
      );

const assignments = (memberIds: ReadonlyArray<number>): Array<Assignment> =>
  [...new Set(memberIds)].map((memberId) => ({ memberId, origin: "assigned" as const }));

const localFields = (event: LocalRecord) => ({
  title: event.title,
  startsAt: toDate(event.start),
  endsAt: toDate(event.end),
  allDay: event.allDay,
  location: event.location ?? null,
  notes: event.notes ?? null,
});

const toCalendarRecord = (row: typeof calendars.$inferSelect) =>
  new CalendarRecord({
    id: row.id,
    accountId: row.accountId,
    providerCalendarId: row.providerCalendarId,
    name: row.name,
    ...(row.color === null ? {} : { color: row.color }),
    selected: row.selected,
    gone: row.gone,
  });

const toScheduleRecord = (row: typeof syncSchedules.$inferSelect) =>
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

/** The types of the hooks, for subclasses: `CalendarAccessBase.FetchRequest`. */
export declare namespace CalendarAccessBase {
  export type Login = Hooks.Login;
  export type ProviderCalendar = Hooks.ProviderCalendar;
  export type FetchRequest = Hooks.FetchRequest;
  export type FetchResult = Hooks.FetchResult;
  export type RawChange = Hooks.RawChange;
  export type LandingRow = Hooks.LandingRow;
  export type Parsed = Hooks.Parsed;
  export type HookError = Hooks.HookError;
}
