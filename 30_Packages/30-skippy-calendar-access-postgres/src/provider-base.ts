import {
  CalendarAccessProvider,
  CalendarAccessError,
  DigestResult,
  type DiscoverRequest,
  type IngestRequest,
  IngestResult,
} from "@h4hkit/skippy-calendar-access-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { type Context, DateTime, Effect } from "effect";
import type * as Hooks from "./hooks";
import { calendarEvents, calendars, landingBatches, landingEvents, syncSchedules } from "./schema";
import {
  chunks,
  failing,
  keepLanding,
  readCursor,
  removedBy,
  toCalendarRecord,
  toDate,
  type Transaction,
} from "./shared";
import { CalendarStore } from "./store";
import { type Assignment, type Fields, fieldsOf, providerIds, unchanged } from "./versions";

/**
 * What every provider shares on its own side of the calendar: storing the calendars it lists, the
 * landing tables, and the digest rules. Subclasses fill in the hooks: listing calendars, fetching
 * raw changes, and parsing one raw change. The events' versions are the store's, which the
 * schedule and events services share.
 */
export abstract class CalendarAccessProviderBase
  extends ResourceAccess.Base(CalendarAccessProvider)
  implements Context.Service.Shape<typeof CalendarAccessProvider>
{
  protected readonly store: CalendarStore;

  constructor(protected readonly db: EffectPgDatabase) {
    super();
    this.store = new CalendarStore(db);
  }

  /** The provider this subclass reads. */
  protected abstract readonly provider: "google" | "apple";

  /** The account's calendars at the provider. */
  protected abstract listCalendars(
    login: CalendarAccessProviderBase.Login,
  ): Effect.Effect<
    ReadonlyArray<CalendarAccessProviderBase.ProviderCalendar>,
    CalendarAccessProviderBase.HookError
  >;
  /** Every change in one calendar since a cursor, or the whole window without one. */
  protected abstract fetchChanges(
    request: CalendarAccessProviderBase.FetchRequest,
  ): Effect.Effect<CalendarAccessProviderBase.FetchResult, CalendarAccessProviderBase.HookError>;
  /** One raw landing row, as a provider-neutral event. */
  protected abstract parse(
    row: CalendarAccessProviderBase.LandingRow,
  ): CalendarAccessProviderBase.Parsed;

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
            yield* this.store.removeCalendarEvents(tx, calendar.id, null, now);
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
      Effect.withSpan("CalendarAccessProvider.discover"),
    );
  }

  ingest(request: IngestRequest) {
    return Effect.gen({ self: this }, function* () {
      const now = yield* DateTime.now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          // Syncs of one account never overlap: a second waits here for the first.
          yield* tx.execute(sql`select pg_advisory_xact_lock(${request.accountId}::bigint)`);

          // Removed while this sync waited, or before: its data must not come back.
          const [schedule] = yield* tx
            .select()
            .from(syncSchedules)
            .where(eq(syncSchedules.accountId, request.accountId));
          if (!schedule) {
            return yield* new CalendarAccessError({ message: "The account has no sync schedule." });
          }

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

          const day = DateTime.startOf(now, "day");
          const from = DateTime.subtract(day, { days: schedule.lookBackDays });
          const to = DateTime.add(day, { days: schedule.lookAheadDays });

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
      Effect.withSpan("CalendarAccessProvider.ingest", {
        attributes: { accountId: request.accountId },
      }),
    );
  }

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
          const existing = yield* this.store.latest(
            tx,
            eq(calendarEvents.accountId, batch.accountId),
          );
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
              yield* this.store.append(tx, current, change.fields, members, null, now);
            } else {
              yield* this.store.insertRoot(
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
            yield* this.store.append(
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
      Effect.withSpan("CalendarAccessProvider.digest", { attributes: { batchId } }),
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
}

/** The types of the hooks, for subclasses: `CalendarAccessProviderBase.FetchRequest`. */
export declare namespace CalendarAccessProviderBase {
  export type Login = Hooks.Login;
  export type ProviderCalendar = Hooks.ProviderCalendar;
  export type FetchRequest = Hooks.FetchRequest;
  export type FetchResult = Hooks.FetchResult;
  export type RawChange = Hooks.RawChange;
  export type LandingRow = Hooks.LandingRow;
  export type Parsed = Hooks.Parsed;
  export type HookError = Hooks.HookError;
}
