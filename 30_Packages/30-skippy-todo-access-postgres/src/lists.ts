import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import {
  type ListDraftRecord,
  ListRecord,
  NotAllOwn,
  TodoAccessError,
  TodoAccessLists,
} from "@h4hkit/skippy-todo-access-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { and, asc, eq, or, sql } from "drizzle-orm";
import { type Context, Effect, Option } from "effect";
import { lists, todos } from "./schema";
import {
  failing,
  fieldsOf,
  fromDate,
  holdIds,
  isConflict,
  now,
  optional,
  stateIds,
  TodoStore,
  type Query,
  type Database,
} from "./shared";

type ListRow = typeof lists.$inferSelect;

/** How many of a list's todos are left: open or waiting, not deleted, not a template (FR-37). */
const left = sql<number>`(select count(*)::int from "todo"."todos" as "t"
  where "t"."list_id" = "lists"."id"
    and not exists (select 1 from "todo"."todos" as "next" where "next"."previous_id" = "t"."id")
    and not "t"."deleted"
    and not ("t"."repeat_id" is not null and "t"."occurs_on" is null)
    and "t"."state_id" in (${stateIds.open}, ${stateIds.waiting}))`;

const toList = (row: ListRow, count: number) =>
  new ListRecord({
    id: row.id,
    name: row.name,
    private: row.private,
    ...optional("archivedAt", row.archivedAt && fromDate(row.archivedAt)),
    left: Number(count),
    createdAt: fromDate(row.createdAt),
    ...optional("createdBy", row.createdBy),
  });

/** Shared lists, and each member's private ones, read only by their owner (FR-38). */
const readable = (viewerId: number) => or(eq(lists.private, false), eq(lists.createdBy, viewerId));

class Lists
  extends ResourceAccess.Base(TodoAccessLists)
  implements Context.Service.Shape<typeof TodoAccessLists>
{
  constructor(private readonly store: TodoStore) {
    super();
  }

  private get db() {
    return this.store.db;
  }

  private read(q: Query, listId: number, viewerId?: number) {
    return Effect.map(
      (q as Database)
        .select({ row: lists, left })
        .from(lists)
        .where(and(eq(lists.id, listId), viewerId === undefined ? undefined : readable(viewerId))),
      ([found]) => (found ? Option.some(toList(found.row, found.left)) : Option.none()),
    );
  }

  list(viewerId: number) {
    return this.db
      .select({ row: lists, left })
      .from(lists)
      .where(readable(viewerId))
      .orderBy(asc(lists.name), asc(lists.id))
      .pipe(
        Effect.map((rows) => rows.map((each) => toList(each.row, each.left))),
        failing("The lists could not be read."),
        Effect.withSpan("TodoAccessLists.list"),
      );
  }

  get(viewerId: number, listId: number) {
    return this.read(this.db, listId, viewerId).pipe(
      failing("The list could not be read."),
      Effect.withSpan("TodoAccessLists.get"),
    );
  }

  add(actorId: number, draft: ListDraftRecord) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      const [row] = yield* this.db
        .insert(lists)
        .values({
          name: draft.name,
          private: draft.private,
          createdAt: at,
          createdBy: actorId,
          updatedAt: at,
          updatedBy: actorId,
        })
        .returning();
      if (!row) return yield* new TodoAccessError({ message: "The list was not stored." });
      return toList(row, 0);
    }).pipe(failing("The list could not be added."), Effect.withSpan("TodoAccessLists.add"));
  }

  update(actorId: number, listId: number, draft: ListDraftRecord) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const [current] = yield* tx
            .select()
            .from(lists)
            .where(eq(lists.id, listId))
            .for("update");
          if (!current) return Option.none();
          if (draft.private && !current.private) {
            // Only while every todo on it is its creator's own (FR-40), checked under the lock.
            const others = yield* this.store.latest(
              tx,
              eq(todos.listId, listId),
              eq(todos.deleted, false),
              sql`not (${todos.holdId} = ${holdIds.own} and ${todos.holderId} is not distinct from ${current.createdBy})`,
            );
            if (others.length > 0) return yield* new NotAllOwn({ listId });
          }
          yield* tx
            .update(lists)
            .set({ name: draft.name, private: draft.private, updatedAt: at, updatedBy: actorId })
            .where(eq(lists.id, listId));
          return yield* this.read(tx, listId);
        }),
      );
    }).pipe(failing("The list could not be changed."), Effect.withSpan("TodoAccessLists.update"));
  }

  private archived(actorId: number, listId: number, archived: boolean) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      yield* this.db
        .update(lists)
        .set({ archivedAt: archived ? at : null, updatedAt: at, updatedBy: actorId })
        .where(eq(lists.id, listId));
      return yield* this.read(this.db, listId);
    });
  }

  archive(actorId: number, listId: number) {
    return this.archived(actorId, listId, true).pipe(
      failing("The list could not be archived."),
      Effect.withSpan("TodoAccessLists.archive"),
    );
  }

  unarchive(actorId: number, listId: number) {
    return this.archived(actorId, listId, false).pipe(
      failing("The list could not be brought back."),
      Effect.withSpan("TodoAccessLists.unarchive"),
    );
  }

  remove(actorId: number, listId: number, choice: "keep" | "remove") {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          if (choice === "remove") {
            const going = yield* this.store.latest(
              tx,
              eq(todos.listId, listId),
              eq(todos.deleted, false),
            );
            for (const each of going) {
              yield* this.store.append(tx, each, { ...fieldsOf(each), deleted: true }, actorId, at);
            }
          }
          // Every version of its todos is then on no list (the key sets it empty).
          const removed = yield* tx.delete(lists).where(eq(lists.id, listId)).returning();
          return removed.length > 0;
        }),
      );
    }).pipe(
      Effect.retry({ times: 3, while: isConflict }),
      failing("The list could not be deleted."),
      Effect.withSpan("TodoAccessLists.remove"),
    );
  }
}

/** Lists in Postgres. */
export const TodoAccessListsPostgres = ResourceAccess.layer(
  TodoAccessLists,
  Effect.gen(function* () {
    const { drizzle } = yield* DatabaseUtility;
    return new Lists(new TodoStore(drizzle));
  }),
);
