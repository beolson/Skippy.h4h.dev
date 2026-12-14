import {
  CalendarAccess,
  type EventRecord,
  LocalRecord,
  QueryRecord,
  RangeRecord,
} from "@h4hkit/skippy-calendar-access-contract";
import {
  CalendarEvent,
  CalendarManagerEvents,
  type EventDraft,
  EventNotFound,
  type EventQuery,
  EventRejected,
  HistoryEntry,
} from "@h4hkit/skippy-calendar-manager-contract";
import { Manager } from "@h4hkit/service-ifx";
import { DateTime, Effect, Option } from "effect";

const toEvent = (record: EventRecord) =>
  new CalendarEvent({
    id: record.id,
    version: record.version,
    provider: record.provider,
    title: record.title,
    start: record.start,
    end: record.end,
    allDay: record.allDay,
    ...(record.location === undefined ? {} : { location: record.location }),
    ...(record.notes === undefined ? {} : { notes: record.notes }),
    members: record.members,
    ownerId: record.ownerId,
    deleted: record.deleted,
    createdAt: record.createdAt,
    ...(record.createdBy === undefined ? {} : { createdBy: record.createdBy }),
    updatedAt: record.updatedAt,
    ...(record.updatedBy === undefined ? {} : { updatedBy: record.updatedBy }),
    ...(record.history
      ? {
          history: record.history.map(
            (entry) =>
              new HistoryEntry({
                version: entry.version,
                updatedAt: entry.updatedAt,
                ...(entry.updatedBy === undefined ? {} : { updatedBy: entry.updatedBy }),
                changes: entry.changes,
              }),
          ),
        }
      : {}),
  });

const toLocal = (draft: EventDraft) =>
  new LocalRecord({
    title: draft.title.trim(),
    start: draft.start,
    end: draft.end,
    allDay: draft.allDay,
    ...(draft.location?.trim() ? { location: draft.location.trim() } : {}),
    ...(draft.notes?.trim() ? { notes: draft.notes.trim() } : {}),
    members: draft.members,
  });

const invalid = (message: string) => new EventRejected({ reason: "invalid", message });
const readOnly = () =>
  new EventRejected({
    reason: "read-only",
    message: "This event comes from Google or iCloud. Change it there.",
  });
const check = (draft: EventDraft) =>
  DateTime.isLessThan(draft.end, draft.start)
    ? Effect.fail(invalid("An event can't end before it starts."))
    : draft.title.trim() === ""
      ? Effect.fail(invalid("An event needs a title."))
      : Effect.void;
const notFound = (id: number) => Effect.fail(new EventNotFound({ id }));

/** The shared calendar's events: those made here, and those synced from Google and iCloud. */
export const CalendarManagerEventsLive = Manager.layer(
  CalendarManagerEvents,
  Effect.gen(function* () {
    const calendar = yield* CalendarAccess;

    const one = (eventId: number) =>
      calendar.events(new QueryRecord({ ids: [eventId], deleted: true })).pipe(
        Effect.orDie,
        Effect.map((records) => records[0]),
      );

    const list = Effect.fn("CalendarManagerEvents.list")(function* (query: EventQuery) {
      // No query reads the whole calendar: it needs ids or a range.
      if (!query.ids && !query.range) return [];
      const records = yield* calendar
        .events(
          new QueryRecord({
            ...(query.ids ? { ids: query.ids } : {}),
            ...(query.range
              ? { range: new RangeRecord({ from: query.range.from, to: query.range.to }) }
              : {}),
            ...(query.memberIds ? { memberIds: query.memberIds } : {}),
            ...(query.providers ? { providers: query.providers } : {}),
            ...(query.deleted === undefined ? {} : { deleted: query.deleted }),
            ...(query.history === undefined ? {} : { history: query.history }),
          }),
        )
        .pipe(Effect.orDie);
      return records.map(toEvent);
    });

    const create = Effect.fn("CalendarManagerEvents.create")(function* (
      actorId: number,
      draft: EventDraft,
    ) {
      yield* check(draft);
      return toEvent(yield* calendar.createEvent(actorId, toLocal(draft)).pipe(Effect.orDie));
    });

    const update = Effect.fn("CalendarManagerEvents.update")(function* (
      actorId: number,
      eventId: number,
      draft: EventDraft,
    ) {
      yield* check(draft);
      const updated = yield* calendar.updateEvent(actorId, eventId, toLocal(draft)).pipe(
        Effect.catchTag("EventReadOnly", () => Effect.fail(readOnly())),
        Effect.catchTag("CalendarAccessError", (error) => Effect.die(error)),
      );
      return Option.isSome(updated) ? toEvent(updated.value) : yield* notFound(eventId);
    });

    const remove = Effect.fn("CalendarManagerEvents.delete")(function* (
      actorId: number,
      eventId: number,
    ) {
      const deleted = yield* calendar.deleteEvent(actorId, eventId).pipe(
        Effect.catchTag("EventReadOnly", () => Effect.fail(readOnly())),
        Effect.catchTag("CalendarAccessError", (error) => Effect.die(error)),
      );
      const record = deleted ? yield* one(eventId) : undefined;
      return record ? toEvent(record) : yield* notFound(eventId);
    });

    const restore = Effect.fn("CalendarManagerEvents.restore")(function* (
      actorId: number,
      eventId: number,
    ) {
      const record = yield* one(eventId);
      if (!record) return yield* notFound(eventId);
      if (record.provider !== "local") return yield* readOnly();
      const restored = yield* calendar.restoreEvent(actorId, eventId).pipe(Effect.orDie);
      return Option.isSome(restored) ? toEvent(restored.value) : yield* notFound(eventId);
    });

    const assign = Effect.fn("CalendarManagerEvents.assign")(function* (
      actorId: number,
      eventId: number,
      memberIds: ReadonlyArray<number>,
    ) {
      const assigned = yield* calendar.assignEvent(actorId, eventId, memberIds).pipe(Effect.orDie);
      return Option.isSome(assigned) ? toEvent(assigned.value) : yield* notFound(eventId);
    });

    return { list, create, update, delete: remove, restore, assign };
  }),
);
