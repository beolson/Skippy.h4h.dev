import {
  CalendarAccessError,
  CalendarAccessEvents,
  EventReadOnly,
  type EventRecord,
  type LocalRecord,
  type QueryRecord,
} from "@h4hkit/skippy-calendar-access-contract";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { and, eq, inArray } from "drizzle-orm";
import { type Context, DateTime, Effect, Option } from "effect";
import { calendarEvents } from "./schema";
import { assignments, failing, isConflict, localFields, retryConflicts, toDate } from "./shared";
import { CalendarStore } from "./store";
import {
  type Assignment,
  type Fields,
  fieldsOf,
  providerIds,
  toRecord,
  unchanged,
  type Version,
} from "./versions";

/** The shared calendar's events: reading them, and the changes members make here. */
class CalendarEvents
  extends ResourceAccess.Base(CalendarAccessEvents)
  implements Context.Service.Shape<typeof CalendarAccessEvents>
{
  constructor(private readonly store: CalendarStore) {
    super();
  }

  private get db() {
    return this.store.db;
  }

  list(query: QueryRecord) {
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
      let found = yield* this.store.latest(
        this.db,
        filters.length > 0 ? and(...filters) : undefined,
      );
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
      const all = yield* this.store.versions(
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
    }).pipe(failing("The events could not be read."), Effect.withSpan("CalendarAccessEvents.list"));
  }

  create(actorId: number, event: LocalRecord) {
    return Effect.gen({ self: this }, function* () {
      const now = toDate(yield* DateTime.now);
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const version = yield* this.store.insertRoot(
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
      Effect.withSpan("CalendarAccessEvents.create"),
    );
  }

  update(actorId: number, eventId: number, event: LocalRecord) {
    return this.change(eventId, "update", (current) => {
      if (current.row.providerId !== providerIds.local) return new EventReadOnly({ id: eventId });
      return {
        fields: { ...localFields(event), deleted: current.row.deleted },
        members: assignments(event.members),
        actorId,
      };
    }).pipe(
      Effect.map(Option.map(([record]) => record)),
      Effect.withSpan("CalendarAccessEvents.update"),
    );
  }

  delete(actorId: number, eventId: number) {
    return this.change(eventId, "delete", (current) => {
      if (current.row.providerId !== providerIds.local) return new EventReadOnly({ id: eventId });
      return {
        fields: { ...fieldsOf(current.row), deleted: true },
        members: current.members,
        actorId,
      };
    }).pipe(Effect.map(Option.isSome), Effect.withSpan("CalendarAccessEvents.delete"));
  }

  restore(actorId: number, eventId: number) {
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
      Effect.withSpan("CalendarAccessEvents.restore"),
    );
  }

  assign(actorId: number, eventId: number, memberIds: ReadonlyArray<number>) {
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
      Effect.withSpan("CalendarAccessEvents.assign"),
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
          const [current] = yield* this.store.latest(tx, eq(calendarEvents.rootEventId, eventId));
          if (!current) return Option.none();
          const decision = decide(current);
          if (decision instanceof EventReadOnly) return yield* decision;
          if (!decision || unchanged(current, decision.fields, decision.members)) {
            return Option.some([toRecord(current), false] as const);
          }
          const next = yield* this.store.append(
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
}

/** The calendar's events, in Postgres. */
export const CalendarAccessEventsPostgres = ResourceAccess.layer(
  CalendarAccessEvents,
  Effect.map(DatabaseUtility, ({ drizzle }) => new CalendarEvents(new CalendarStore(drizzle))),
);
