import { Manager } from "@h4hkit/service-ifx";
import {
  ListDraftRecord,
  type ListRecord,
  TodoAccessLists,
  TodoAccessTodos,
  TodoQueryRecord,
} from "@h4hkit/skippy-todo-access-contract";
import {
  type ListDraft,
  ListNotFound,
  ListRejected,
  TodoList,
  TodoListDetail,
  TodoManagerLists,
} from "@h4hkit/skippy-todo-manager-contract";
import { UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { Effect, Option } from "effect";
import { actorOf, byDate, HouseholdTimeZone, isManager, tidy, todayIn, toTodo } from "./shared";

const toList = (record: ListRecord) =>
  new TodoList({
    id: record.id,
    name: record.name,
    private: record.private,
    archived: record.archivedAt !== undefined,
    left: record.left,
    ...(record.createdBy === undefined ? {} : { createdBy: record.createdBy }),
  });

const notFound = (id: number) => new ListNotFound({ id, message: "That list no longer exists." });
const invalid = (message: string) => new ListRejected({ reason: "invalid", message });
const forbidden = (message: string) => new ListRejected({ reason: "forbidden", message });

/** Shared and private lists (FR-36–42). */
export const TodoManagerListsLive = Manager.layer(
  TodoManagerLists,
  Effect.gen(function* () {
    const lists = yield* TodoAccessLists;
    const todos = yield* TodoAccessTodos;
    const members = yield* UserAccessMembers;
    const today = todayIn(yield* HouseholdTimeZone);

    /** A list the actor may read. A private one is only ever its owner's (FR-38). */
    const read = (actorId: number, listId: number) =>
      lists.get(actorId, listId).pipe(
        Effect.orDie,
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(notFound(listId)),
            onSome: (list: ListRecord) => Effect.succeed(list),
          }),
        ),
      );

    /** A list the actor may change: a shared one by its creator or a manager (FR-40). */
    const changeable = (actorId: number, listId: number) =>
      Effect.gen(function* () {
        const list = yield* read(actorId, listId);
        const actor = yield* actorOf(members, actorId);
        if (Option.isNone(actor))
          return yield* forbidden("Only a member of the household can do that.");
        const own = list.createdBy === actorId;
        if (!own && (list.private || !isManager(actor))) {
          return yield* forbidden("Only whoever made this list, or a manager, can change it.");
        }
        return list;
      });

    const found = (listId: number) => (list: Option.Option<ListRecord>) =>
      Option.match(list, {
        onNone: () => Effect.fail(notFound(listId)),
        onSome: (each) => Effect.succeed(toList(each)),
      });

    const checkName = (draft: ListDraft) => {
      const name = tidy(draft.name);
      return name ? Effect.succeed(name) : Effect.fail(invalid("A list needs a name."));
    };

    return {
      list: Effect.fn("TodoManagerLists.list")(function* (actorId: number) {
        const all = yield* lists.list(actorId).pipe(Effect.orDie);
        return all.map(toList);
      }),

      get: Effect.fn("TodoManagerLists.get")(function* (actorId: number, listId: number) {
        const list = yield* read(actorId, listId);
        const day = yield* today;
        const onIt = yield* todos
          .list(actorId, new TodoQueryRecord({ listId, states: [] }))
          .pipe(Effect.orDie);
        const left = (state: string) => state === "open" || state === "waiting";
        return new TodoListDetail({
          list: toList(list),
          todos: [
            ...onIt.filter((each) => left(each.state)).sort(byDate),
            ...onIt.filter((each) => !left(each.state)).sort(byDate),
          ].map((each) => toTodo(each, day)),
        });
      }),

      add: Effect.fn("TodoManagerLists.add")(function* (actorId: number, draft: ListDraft) {
        const actor = yield* actorOf(members, actorId);
        if (Option.isNone(actor))
          return yield* forbidden("Only a member of the household can do that.");
        const name = yield* checkName(draft);
        const added = yield* lists
          .add(actorId, new ListDraftRecord({ name, private: draft.private }))
          .pipe(Effect.orDie);
        return toList(added);
      }),

      update: Effect.fn("TodoManagerLists.update")(function* (
        actorId: number,
        listId: number,
        draft: ListDraft,
      ) {
        const list = yield* changeable(actorId, listId);
        const name = yield* checkName(draft);
        if (draft.private !== list.private && list.createdBy !== actorId) {
          return yield* forbidden("Only whoever made the list can make it private.");
        }
        const updated = yield* lists
          .update(actorId, listId, new ListDraftRecord({ name, private: draft.private }))
          .pipe(
            Effect.catchTags({
              TodoAccessError: (error) => Effect.die(error),
              NotAllOwn: () =>
                Effect.fail(
                  invalid("It can be made private only while every todo on it is your own."),
                ),
            }),
          );
        return yield* found(listId)(updated);
      }),

      archive: Effect.fn("TodoManagerLists.archive")(function* (actorId: number, listId: number) {
        yield* changeable(actorId, listId);
        return yield* found(listId)(yield* lists.archive(actorId, listId).pipe(Effect.orDie));
      }),

      unarchive: Effect.fn("TodoManagerLists.unarchive")(function* (
        actorId: number,
        listId: number,
      ) {
        yield* changeable(actorId, listId);
        return yield* found(listId)(yield* lists.unarchive(actorId, listId).pipe(Effect.orDie));
      }),

      remove: Effect.fn("TodoManagerLists.remove")(function* (
        actorId: number,
        listId: number,
        choice: "keep" | "remove",
      ) {
        const list = yield* changeable(actorId, listId);
        // Only a private list's todos go with it, at its owner's choice; a shared list's stay (FR-41).
        if (choice === "remove" && !list.private) {
          return yield* invalid("A shared list's todos stay when it is deleted.");
        }
        if (!(yield* lists.remove(actorId, listId, choice).pipe(Effect.orDie))) {
          return yield* notFound(listId);
        }
      }),
    };
  }),
);
