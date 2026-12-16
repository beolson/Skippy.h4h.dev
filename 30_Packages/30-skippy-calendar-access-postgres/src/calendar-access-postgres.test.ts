/** Needs `DB_URI` (for example from a running `just dev`); skipped without it. */
import { fileURLToPath } from "node:url";
import {
  CalendarAccessEvents,
  CalendarAccessSchedule,
  EventReadOnly,
  LocalRecord,
  QueryRecord,
  RangeRecord,
  SetupRecord,
  SyncCounts,
} from "@h4hkit/skippy-calendar-access-contract";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { DateTime, Deferred, Effect, Fiber, Layer, Option, Redacted } from "effect";
import { expect, test } from "vite-plus/test";
import {
  CalendarAccessEventsPostgres,
  CalendarAccessProviderBase,
  CalendarAccessSchedulePostgres,
} from "./index";

interface FakeEvent {
  readonly title: string;
  readonly start: string;
  readonly end: string;
  readonly status?: "cancelled" | "declined";
}

/** A provider whose calendars and changes the test scripts. */
class FakeCalendar extends CalendarAccessProviderBase {
  protected readonly provider = "apple" as const;
  calendarsAtProvider: Array<CalendarAccessProviderBase.ProviderCalendar> = [];
  /** What the next fetch of each calendar returns. */
  next = new Map<string, CalendarAccessProviderBase.FetchResult>();
  requests: Array<CalendarAccessProviderBase.FetchRequest> = [];

  protected listCalendars() {
    return Effect.succeed(this.calendarsAtProvider);
  }
  protected fetchChanges(request: CalendarAccessProviderBase.FetchRequest) {
    this.requests.push(request);
    return Effect.succeed(
      this.next.get(request.providerCalendarId) ?? {
        full: false,
        cursor: request.cursor,
        changes: [],
      },
    );
  }
  protected parse(row: CalendarAccessProviderBase.LandingRow): CalendarAccessProviderBase.Parsed {
    try {
      const event = JSON.parse(row.payload) as FakeEvent;
      if (event.status === "cancelled") return { _tag: "cancelled" };
      return {
        _tag: "event",
        title: event.title,
        start: DateTime.makeUnsafe(event.start),
        end: DateTime.makeUnsafe(event.end),
        allDay: false,
        declined: event.status === "declined",
      };
    } catch (error) {
      return { _tag: "unparseable", reason: String(error) };
    }
  }
}

const upsert = (providerEventId: string, event: FakeEvent) => ({
  providerEventId,
  change: "upserted" as const,
  payload: JSON.stringify(event),
});

const day = (offset: number, hour = 9) => {
  const date = new Date();
  date.setUTCHours(hour, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString();
};

const userMigrations = fileURLToPath(
  new URL("../../30-skippy-user-access-postgres/drizzle", import.meta.url),
);

test.skipIf(process.env["DB_URI"] === undefined)(
  "syncs, versions and removes events",
  async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const { drizzle: db } = yield* DatabaseUtility;
        yield* migrate(db, { migrationsFolder: userMigrations, migrationsSchema: "user" });
        // The provider's side is the fake's; the schedule and the events are the module's own.
        const access = new FakeCalendar(db);
        const schedule = yield* CalendarAccessSchedule;
        const events = yield* CalendarAccessEvents;
        yield* schedule.migrate();

        // UserAccess's rows, written directly: this package doesn't import its tables.
        const id = (result: { readonly rows: ReadonlyArray<Record<string, unknown>> }) => ({
          id: Number(result.rows[0]?.id),
        });
        const ann = id(
          yield* db.execute(
            sql`insert into "user".members (display_name, color) values ('Ann', 'teal') returning id`,
          ),
        );
        const ben = id(
          yield* db.execute(
            sql`insert into "user".members (display_name, color) values ('Ben', 'pink') returning id`,
          ),
        );
        const account = id(
          yield* db.execute(
            sql`insert into "user".accounts (member_id, provider_id, label, status)
                values (${ann.id}, 3, 'ann@example.com', 'connected') returning id`,
          ),
        );
        const login = { login: "ann@example.com", secret: Redacted.make("pw") };

        // Discover: new calendars start unselected.
        access.calendarsAtProvider = [
          { providerCalendarId: "home", name: "Home" },
          { providerCalendarId: "work", name: "Work", color: "#00ff00" },
        ];
        const found = yield* access.discover({ accountId: account.id, ...login });
        expect(found.map((c) => [c.name, c.selected])).toEqual([
          ["Home", false],
          ["Work", false],
        ]);
        const home = found.find((c) => c.name === "Home")!;

        // Configure: due now, claimed once.
        yield* schedule.configure(
          ann.id,
          account.id,
          new SetupRecord({
            calendarIds: [home.id],
            intervalMinutes: 15,
            lookBackDays: 30,
            lookAheadDays: 60,
          }),
        );
        const now = yield* DateTime.now;
        const claimed = yield* schedule.claimDue(DateTime.add(now, { seconds: 1 }), 100);
        expect(claimed.map((due) => due.accountId)).toContain(account.id);
        const again = yield* schedule.claimDue(DateTime.add(now, { seconds: 1 }), 100);
        expect(again.map((due) => due.accountId)).not.toContain(account.id);

        // Asked for, it is due again; an account with no schedule isn't.
        yield* schedule.requestSync(account.id);
        yield* schedule.requestSync(999_999_999);
        const asked = yield* schedule.claimDue(DateTime.add(now, { seconds: 1 }), 100);
        expect(asked.map((due) => due.accountId)).toContain(account.id);

        // A failed sync shows until the next one finishes; the last finished sync's counts stay.
        const lastSync = () =>
          schedule.calendars([account.id]).pipe(Effect.map((records) => records[0]?.schedule));
        yield* schedule.recordSync(
          account.id,
          now,
          new SyncCounts({ landed: 5, upserted: 2, removed: 1 }),
        );
        yield* schedule.recordSyncFailure(account.id, now, "iCloud didn't answer.");
        expect(yield* lastSync()).toMatchObject({
          lastSync: { landed: 5, upserted: 2, removed: 1 },
          lastFailure: "iCloud didn't answer.",
        });
        yield* schedule.recordSync(
          account.id,
          now,
          new SyncCounts({ landed: 6, upserted: 0, removed: 0 }),
        );
        const recovered = yield* lastSync();
        expect(recovered?.lastSync).toMatchObject({ landed: 6, upserted: 0, removed: 0 });
        expect(recovered?.lastFailedAt).toBeUndefined();
        expect(recovered?.lastFailure).toBeUndefined();

        // A full pull: a single event and two occurrences of a recurring one.
        access.next.set("home", {
          full: true,
          cursor: "token-1",
          changes: [
            upsert("dentist", { title: "Dentist", start: day(1), end: day(1, 10) }),
            upsert("swim#1", { title: "Swim", start: day(2), end: day(2, 10) }),
            upsert("swim#2", { title: "Swim", start: day(9), end: day(9, 10) }),
            upsert("old", { title: "Old", start: day(-400), end: day(-400, 10) }),
            upsert("broken", { title: "x", start: "not a date", end: "x" } as FakeEvent),
          ],
        });
        const first = yield* access.ingest({
          syncId: `${account.id}/1`,
          accountId: account.id,
          memberId: ann.id,
          ...login,
        });
        expect(first.full).toBe(true);
        expect(first.landed).toBe(5);
        const digested = yield* access.digest(first.batchId);
        expect(digested).toMatchObject({ upserted: 3, removed: 0, skipped: 2 });
        // Digesting again changes nothing.
        expect(yield* access.digest(first.batchId)).toMatchObject({ upserted: 3, skipped: 2 });

        const range = new RangeRecord({
          from: DateTime.add(now, { days: -1 }),
          to: DateTime.add(now, { days: 30 }),
        });
        const mine = { range, memberIds: [ann.id] };
        const synced = yield* events.list(new QueryRecord({ ...mine, providers: ["apple"] }));
        expect(synced.map((e) => e.title)).toEqual(["Dentist", "Swim", "Swim"]);
        expect(synced.every((e) => e.ownerId === ann.id && e.provider === "apple")).toBe(true);
        const dentist = synced[0]!;

        // Assigning Ben survives the next sync.
        const assigned = yield* events.assign(ben.id, dentist.id, [ben.id]);
        expect(Option.getOrThrow(assigned).members).toEqual(
          [ann.id, ben.id].toSorted((a, b) => a - b),
        );
        // Synced events are read-only.
        const refused = yield* Effect.flip(
          events.update(
            ben.id,
            dentist.id,
            new LocalRecord({ title: "x", start: now, end: now, allDay: false, members: [] }),
          ),
        );
        expect(refused).toBeInstanceOf(EventReadOnly);

        // Incremental: the dentist moves, one occurrence of the swim goes.
        access.next.set("home", {
          full: false,
          cursor: "token-2",
          changes: [
            upsert("dentist", { title: "Dentist (moved)", start: day(3), end: day(3, 10) }),
            { providerEventId: "swim", change: "removed" },
            upsert("swim#2", { title: "Swim", start: day(9), end: day(9, 10) }),
          ],
        });
        const second = yield* access.ingest({
          syncId: `${account.id}/2`,
          accountId: account.id,
          memberId: ann.id,
          ...login,
        });
        expect(second.full).toBe(false);
        expect(access.requests.at(-1)?.cursor).toBe("token-1");
        expect(yield* access.digest(second.batchId)).toMatchObject({
          upserted: 1,
          removed: 1,
          skipped: 0,
        });

        const [moved] = yield* events.list(new QueryRecord({ ids: [dentist.id], history: true }));
        expect(moved?.title).toBe("Dentist (moved)");
        expect(moved?.members).toContain(ben.id);
        expect(moved?.history?.map((h) => h.version)).toEqual([1, 2, 3]);
        expect(moved?.history?.[2]?.changes.map((c) => c.field)).toEqual(["title", "start", "end"]);
        expect(moved?.history?.[2]?.updatedBy).toBeUndefined();
        const after = yield* events.list(new QueryRecord({ ...mine, providers: ["apple"] }));
        expect(after.map((e) => e.title)).toEqual(["Dentist (moved)", "Swim"]);

        // A local event: created, edited, deleted and restored, each a version.
        const created = yield* events.create(
          ben.id,
          new LocalRecord({
            title: "Pizza",
            start: now,
            end: DateTime.add(now, { hours: 1 }),
            allDay: false,
            members: [ann.id],
          }),
        );
        expect(created).toMatchObject({
          provider: "local",
          version: 1,
          ownerId: ben.id,
          members: [ann.id],
        });
        yield* events.update(
          ann.id,
          created.id,
          new LocalRecord({
            title: "Pizza night",
            start: now,
            end: DateTime.add(now, { hours: 2 }),
            allDay: false,
            members: [ann.id, ben.id],
          }),
        );
        expect(yield* events.delete(ann.id, created.id)).toBe(true);
        expect(yield* events.list(new QueryRecord({ ids: [created.id] }))).toEqual([]);
        const restored = yield* events.restore(ben.id, created.id);
        expect(Option.getOrThrow(restored)).toMatchObject({
          title: "Pizza night",
          deleted: false,
          version: 4,
        });
        expect(
          yield* events.update(
            ann.id,
            999_999_999,
            new LocalRecord({ title: "x", start: now, end: now, allDay: false, members: [] }),
          ),
        ).toEqual(Option.none());

        // Deselecting the calendar removes its events; removing the account removes everything.
        yield* schedule.configure(
          ann.id,
          account.id,
          new SetupRecord({
            calendarIds: [],
            intervalMinutes: 15,
            lookBackDays: 30,
            lookAheadDays: 60,
          }),
        );
        expect((yield* events.list(new QueryRecord(mine))).map((e) => e.title)).toEqual([
          "Pizza night",
        ]);
        // Removing waits while a sync holds the account's lock.
        const held = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        const running = yield* Effect.forkChild(
          db.transaction((tx) =>
            Effect.gen(function* () {
              yield* tx.execute(sql`select pg_advisory_xact_lock(${account.id}::bigint)`);
              yield* Deferred.succeed(held, undefined);
              yield* Deferred.await(release);
            }),
          ),
        );
        yield* Deferred.await(held);
        const removing = yield* Effect.forkChild(schedule.removeAccount(account.id));
        yield* Effect.sleep("200 millis");
        expect((yield* schedule.calendars([account.id]))[0]?.schedule).toBeDefined();
        yield* Deferred.succeed(release, undefined);
        yield* Fiber.join(running);
        yield* Fiber.join(removing);
        // Safe to repeat, and a sync that was waiting lands nothing.
        yield* schedule.removeAccount(account.id);
        const late = yield* Effect.flip(
          access.ingest({
            syncId: `${account.id}/late`,
            accountId: account.id,
            memberId: ann.id,
            ...login,
          }),
        );
        expect(late.message).toBe("The account has no sync schedule.");
        expect(yield* schedule.calendars([account.id])).toMatchObject([
          { accountId: account.id, calendars: [] },
        ]);
        yield* db.execute(sql`delete from "user".accounts where id = ${account.id}`);

        // A removed member: their tag leaves shared events; an event of theirs alone is deleted,
        // and can be brought back from its history. A second run changes nothing.
        const solo = yield* events.create(
          ann.id,
          new LocalRecord({
            title: "Ben's swim",
            start: now,
            end: DateTime.add(now, { hours: 1 }),
            allDay: false,
            members: [ben.id],
          }),
        );
        yield* schedule.removeMember(ben.id);
        yield* schedule.removeMember(ben.id);
        const [shared] = yield* events.list(new QueryRecord({ ids: [created.id] }));
        expect(shared).toMatchObject({ title: "Pizza night", members: [ann.id], version: 5 });
        const [gone] = yield* events.list(
          new QueryRecord({ ids: [solo.id], deleted: true, history: true }),
        );
        expect(gone).toMatchObject({ deleted: true, version: 2, members: [ben.id] });
        expect(gone?.history?.[1]?.updatedBy).toBeUndefined();
      }).pipe(
        Effect.provide(
          Layer.mergeAll(CalendarAccessSchedulePostgres, CalendarAccessEventsPostgres).pipe(
            Layer.provideMerge(DatabaseUtilityPostgres),
          ),
        ),
      ),
    );
  },
  60_000,
);
