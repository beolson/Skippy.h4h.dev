import { Manager } from "@h4hkit/service-ifx";
import {
  NewTodoRecord,
  SuggestionDraftRecord,
  type SuggestionRecord,
  TodoAccessLists,
  TodoAccessTodos,
  TodoEditRecord,
  TodoQueryRecord,
  type TodoRecord,
} from "@h4hkit/skippy-todo-access-contract";
import {
  AlreadyClaimed,
  DatedTodo,
  type LocalDate,
  Photo,
  type RepeatScope,
  Suggestion,
  type SuggestionDraft,
  SuggestionNotFound,
  SuggestionRejected,
  Suggestions,
  TodoBoard,
  type TodoDraft,
  TodoManagerTodos,
  type TodoQuery,
} from "@h4hkit/skippy-todo-manager-contract";
import { UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { DateTime, Effect, Option } from "effect";
import {
  type Actor,
  actorOf,
  byDate,
  changed,
  checkPhotos,
  checkReward,
  checkRule,
  forbidden,
  HouseholdTimeZone,
  invalid,
  isExpired,
  isManager,
  mayChange,
  mayDo,
  notFound,
  tidy,
  todayIn,
  toTodo,
} from "./shared";

/** How long a deleted todo can be restored (FR-6). */
const restoreDays = 30;

const toSuggestion = (record: SuggestionRecord) =>
  new Suggestion({
    id: record.id,
    memberId: record.memberId,
    title: record.title,
    ...(record.note === undefined ? {} : { note: record.note }),
    ...(record.dueOn === undefined ? {} : { dueOn: record.dueOn }),
    photoIds: record.photoIds,
    ...(record.createdBy === undefined ? {} : { suggestedBy: record.createdBy }),
    suggestedAt: record.createdAt,
  });

const suggestionGone = () =>
  new SuggestionNotFound({ message: "That suggestion is no longer waiting." });

/** A member's todos: own, assigned, up for grabs and repeating, suggestions, and the calendar's. */
export const TodoManagerTodosLive = Manager.layer(
  TodoManagerTodos,
  Effect.gen(function* () {
    const todos = yield* TodoAccessTodos;
    const lists = yield* TodoAccessLists;
    const members = yield* UserAccessMembers;
    const today = todayIn(yield* HouseholdTimeZone);

    /** The actor, who must be an active member. */
    const active = (actorId: number) =>
      Effect.flatMap(actorOf(members, actorId), (actor) =>
        Option.isSome(actor)
          ? Effect.succeed(actor)
          : Effect.fail(forbidden("Only a member of the household can do that.")),
      );

    /** A todo the actor may read, deleted or not. */
    const read = (actorId: number, todoId: number) =>
      todos.get(actorId, todoId).pipe(
        Effect.orDie,
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(notFound(todoId)),
            onSome: (todo: TodoRecord) => Effect.succeed(todo),
          }),
        ),
      );

    /** A todo that isn't deleted. */
    const live = (actorId: number, todoId: number) =>
      Effect.flatMap(read(actorId, todoId), (todo) =>
        todo.deleted ? Effect.fail(notFound(todoId)) : Effect.succeed(todo),
      );

    /** The result of a change: the todo now, or not found. */
    const result = (todoId: number) => (found: Option.Option<TodoRecord>) =>
      Effect.flatMap(today, (day) =>
        Option.match(found, {
          onNone: () => Effect.fail(notFound(todoId)),
          onSome: (todo) => Effect.succeed(toTodo(todo, day)),
        }),
      );

    /**
     * Whether the todo may go on the list (FR-38, 39, 42): not an archived one; a private one holds
     * only its owner's own todos; a shared one takes assigned todos only from managers.
     */
    const checkList = (
      actor: Actor,
      listId: number | undefined,
      hold: TodoRecord["hold"],
      holderId: number | undefined,
    ) =>
      Effect.gen(function* () {
        if (listId === undefined || Option.isNone(actor)) return;
        const found = yield* lists.get(actor.value.id, listId).pipe(Effect.orDie);
        if (Option.isNone(found)) return yield* invalid("That list no longer exists.");
        const list = found.value;
        if (list.archivedAt !== undefined) {
          return yield* invalid(`"${list.name}" is archived: choose another list.`);
        }
        if (list.private) {
          if (hold !== "own" || holderId !== actor.value.id || list.createdBy !== actor.value.id) {
            return yield* invalid("Only your own todos can go on your private list.");
          }
        } else if (hold === "assigned" && !isManager(actor)) {
          return yield* forbidden("Only a manager can put an assigned todo on a list.");
        }
      });

    /** The draft as the access takes it, or why it can't be kept. */
    const checkDraft = (draft: TodoDraft) =>
      Effect.gen(function* () {
        const title = tidy(draft.title);
        if (!title) return yield* invalid("A todo needs a title.");
        if (draft.dueOn !== undefined && draft.expiresOn !== undefined) {
          return yield* invalid("A todo has a due date or an expire-by date, not both.");
        }
        const photos = yield* checkPhotos(draft.photos);
        const repeat = draft.repeat ? yield* checkRule(draft.repeat) : undefined;
        const note = draft.note?.trim();
        return {
          title,
          ...(note ? { note } : {}),
          ...(draft.listId === undefined ? {} : { listId: draft.listId }),
          ...(draft.dueOn === undefined ? {} : { dueOn: draft.dueOn }),
          ...(draft.expiresOn === undefined ? {} : { expiresOn: draft.expiresOn }),
          photos,
          ...(repeat ? { repeat } : {}),
        };
      });

    /** Adds a new todo, held as given. */
    const create = (
      actor: Actor,
      draft: TodoDraft,
      hold: "own" | "assigned" | "open",
      holderId: number | undefined,
    ) =>
      Effect.gen(function* () {
        const actorId = Option.getOrThrow(actor).id;
        const checked = yield* checkDraft(draft);
        const reward = yield* checkReward(draft.reward);
        if (reward !== undefined && (hold === "own" || !isManager(actor))) {
          return yield* forbidden(
            "Only a manager can offer a reward, on assigned or up-for-grabs todos.",
          );
        }
        yield* checkList(actor, checked.listId, hold, holderId);
        const day = yield* today;
        const added = yield* todos
          .add(
            actorId,
            new NewTodoRecord({
              ...checked,
              hold,
              ...(holderId === undefined ? {} : { holderId }),
              ...(hold === "assigned" ? { assignedBy: actorId } : {}),
              ...(reward === undefined ? {} : { rewardCents: reward }),
              today: day,
            }),
          )
          .pipe(Effect.orDie);
        return toTodo(added, day);
      });

    /** A member a todo or suggestion can be for: active in the household. */
    const activeMember = (memberId: number) =>
      Effect.map(actorOf(members, memberId), Option.isSome);

    return {
      list: Effect.fn("TodoManagerTodos.list")(function* (actorId: number, query: TodoQuery) {
        const day = yield* today;
        const actor = yield* actorOf(members, actorId);
        const memberId = query.memberId ?? actorId;
        const read = (filter: ConstructorParameters<typeof TodoQueryRecord>[0]) =>
          todos.list(actorId, new TodoQueryRecord(filter)).pipe(Effect.orDie);
        if (query.done) {
          const done = yield* read({ holderId: memberId, states: ["done", "missed"] });
          const when = (todo: TodoRecord) =>
            todo.doneAt ? DateTime.toEpochMillis(todo.doneAt) : 0;
          return new TodoBoard({
            todos: [...done]
              .sort(
                (a, b) => when(b) - when(a) || (b.occursOn ?? "").localeCompare(a.occursOn ?? ""),
              )
              .map((each) => toTodo(each, day)),
            upForGrabs: [],
            expired: [],
          });
        }
        const held = yield* read({ holderId: memberId, states: ["open", "waiting"] });
        const grabs = yield* read({ unclaimed: true, states: ["open"] });
        const expired = (yield* read({ states: ["open"] })).filter(
          (each) =>
            isExpired(each, day) &&
            (isManager(actor)
              ? each.hold !== "own" || each.holderId === actorId
              : each.holderId === actorId),
        );
        const current = (each: TodoRecord) => !isExpired(each, day);
        return new TodoBoard({
          todos: held
            .filter(current)
            .sort(byDate)
            .map((each) => toTodo(each, day)),
          upForGrabs: grabs
            .filter(current)
            .sort(byDate)
            .map((each) => toTodo(each, day)),
          expired: expired.sort(byDate).map((each) => toTodo(each, day)),
        });
      }),

      get: Effect.fn("TodoManagerTodos.get")(function* (actorId: number, todoId: number) {
        const todo = yield* live(actorId, todoId);
        return toTodo(todo, yield* today);
      }),

      add: Effect.fn("TodoManagerTodos.add")(function* (actorId: number, draft: TodoDraft) {
        const actor = yield* active(actorId);
        return yield* create(actor, draft, "own", actorId);
      }),

      assign: Effect.fn("TodoManagerTodos.assign")(function* (
        actorId: number,
        memberId: number,
        draft: TodoDraft,
      ) {
        const actor = yield* actorOf(members, actorId);
        if (!isManager(actor)) return yield* forbidden("Only a manager can assign a todo.");
        if (!(yield* activeMember(memberId))) {
          return yield* invalid("That member isn't in the household.");
        }
        return yield* create(actor, draft, "assigned", memberId);
      }),

      post: Effect.fn("TodoManagerTodos.post")(function* (actorId: number, draft: TodoDraft) {
        const actor = yield* active(actorId);
        return yield* create(actor, draft, "open", undefined);
      }),

      update: Effect.fn("TodoManagerTodos.update")(function* (
        actorId: number,
        todoId: number,
        seen: number,
        draft: TodoDraft,
        scope: RepeatScope,
      ) {
        const actor = yield* actorOf(members, actorId);
        const current = yield* live(actorId, todoId);
        if (!mayChange(actor, current)) {
          return yield* forbidden(
            current.hold === "own"
              ? "Only its member can change their own todo."
              : current.hold === "assigned"
                ? "Only a manager can change an assigned todo."
                : "Only whoever posted it, before it is claimed, or a manager can change it.",
          );
        }
        const checked = yield* checkDraft(draft);
        if (checked.listId !== current.listId) {
          yield* checkList(actor, checked.listId, current.hold, current.holderId);
        }
        const day = yield* today;
        const updated = yield* todos
          .update(actorId, todoId, seen, new TodoEditRecord(checked), scope)
          .pipe(
            Effect.catchTags({
              TodoAccessError: (error) => Effect.die(error),
              StaleVersion: (error) => Effect.fail(changed(day)(error)),
            }),
          );
        return yield* result(todoId)(updated);
      }),

      checkOff: Effect.fn("TodoManagerTodos.checkOff")(function* (
        actorId: number,
        todoId: number,
        seen: number,
      ) {
        const actor = yield* actorOf(members, actorId);
        const current = yield* live(actorId, todoId);
        const day = yield* today;
        if (!mayDo(actor, current)) {
          return yield* forbidden(
            current.hold === "open" && current.holderId === undefined
              ? "Claim it first, then check it off."
              : "Only whoever has this todo can check it off.",
          );
        }
        if (isExpired(current, day)) {
          return yield* invalid(
            `This todo expired after ${current.expiresOn}: it can't be checked off.`,
          );
        }
        // A reward waits for a manager's approval; managers earn none, so theirs is done (FR-18, 21).
        const waits = current.hold !== "own" && (current.rewardCents ?? 0) > 0 && !isManager(actor);
        const done = yield* todos.checkOff(actorId, todoId, seen, waits, day).pipe(
          Effect.catchTags({
            TodoAccessError: (error) => Effect.die(error),
            StaleVersion: (error) => Effect.fail(changed(day)(error)),
          }),
        );
        return yield* result(todoId)(done);
      }),

      uncheck: Effect.fn("TodoManagerTodos.uncheck")(function* (
        actorId: number,
        todoId: number,
        seen: number,
      ) {
        const actor = yield* actorOf(members, actorId);
        const current = yield* live(actorId, todoId);
        if (!mayDo(actor, current)) {
          return yield* forbidden("Only whoever did this todo can uncheck it.");
        }
        if (current.approved) {
          return yield* invalid("Its reward was approved, so it stays done.");
        }
        const day = yield* today;
        const open = yield* todos.uncheck(actorId, todoId, seen).pipe(
          Effect.catchTags({
            TodoAccessError: (error) => Effect.die(error),
            StaleVersion: (error) => Effect.fail(changed(day)(error)),
          }),
        );
        return yield* result(todoId)(open);
      }),

      remove: Effect.fn("TodoManagerTodos.remove")(function* (
        actorId: number,
        todoId: number,
        seen: number,
        scope: RepeatScope,
      ) {
        const actor = yield* actorOf(members, actorId);
        const current = yield* live(actorId, todoId);
        if (!mayChange(actor, current)) {
          return yield* forbidden("You can't delete this todo.");
        }
        const day = yield* today;
        const removed = yield* todos.remove(actorId, todoId, seen, scope).pipe(
          Effect.catchTags({
            TodoAccessError: (error) => Effect.die(error),
            StaleVersion: (error) => Effect.fail(changed(day)(error)),
          }),
        );
        if (!removed) return yield* notFound(todoId);
      }),

      deleted: Effect.fn("TodoManagerTodos.deleted")(function* (actorId: number) {
        const actor = yield* actorOf(members, actorId);
        const day = yield* today;
        const since = DateTime.subtract(yield* DateTime.now, { days: restoreDays });
        const found = yield* todos.deleted(actorId, since).pipe(Effect.orDie);
        return found.filter((each) => mayChange(actor, each)).map((each) => toTodo(each, day));
      }),

      restore: Effect.fn("TodoManagerTodos.restore")(function* (actorId: number, todoId: number) {
        const actor = yield* actorOf(members, actorId);
        const current = yield* read(actorId, todoId);
        if (!current.deleted) return toTodo(current, yield* today);
        if (!mayChange(actor, current)) return yield* forbidden("You can't restore this todo.");
        const restored = yield* todos.restore(actorId, todoId).pipe(Effect.orDie);
        if (Option.isNone(restored)) {
          return yield* invalid(
            `It was deleted over ${restoreDays} days ago, and is gone for good.`,
          );
        }
        return toTodo(restored.value, yield* today);
      }),

      reassign: Effect.fn("TodoManagerTodos.reassign")(function* (
        actorId: number,
        todoId: number,
        seen: number,
        memberId: number,
      ) {
        const actor = yield* actorOf(members, actorId);
        if (!isManager(actor)) return yield* forbidden("Only a manager can reassign a todo.");
        if (!(yield* activeMember(memberId))) {
          return yield* invalid("That member isn't in the household.");
        }
        const current = yield* live(actorId, todoId);
        if (current.hold === "own") {
          return yield* invalid("A member's own todo can't be reassigned.");
        }
        const day = yield* today;
        const moved = yield* todos.reassign(actorId, todoId, seen, memberId).pipe(
          Effect.catchTags({
            TodoAccessError: (error) => Effect.die(error),
            StaleVersion: (error) => Effect.fail(changed(day)(error)),
          }),
        );
        return yield* result(todoId)(moved);
      }),

      reoffer: Effect.fn("TodoManagerTodos.reoffer")(function* (
        actorId: number,
        todoId: number,
        expiresOn: LocalDate,
      ) {
        const actor = yield* actorOf(members, actorId);
        if (!isManager(actor)) return yield* forbidden("Only a manager can offer a todo again.");
        const current = yield* live(actorId, todoId);
        const day = yield* today;
        if (current.hold === "own" || !isExpired(current, day)) {
          return yield* invalid(
            "Only an expired assigned or up-for-grabs todo can be offered again.",
          );
        }
        if (expiresOn < day) return yield* invalid("Its new expire-by date can't be in the past.");
        const offered = yield* todos.reoffer(actorId, todoId, expiresOn).pipe(Effect.orDie);
        return yield* result(todoId)(offered);
      }),

      claim: Effect.fn("TodoManagerTodos.claim")(function* (actorId: number, todoId: number) {
        const claimed = yield* todos.claim(actorId, todoId).pipe(
          Effect.catchTags({
            TodoAccessError: (error) => Effect.die(error),
            Taken: () =>
              Effect.fail(new AlreadyClaimed({ message: "Someone else claimed it first." })),
          }),
        );
        const todo = yield* result(todoId)(claimed);
        if (todo.deletedAt !== undefined) return yield* notFound(todoId);
        if (todo.holderId !== actorId) {
          return yield* new AlreadyClaimed({ message: "That todo isn't up for grabs." });
        }
        return todo;
      }),

      release: Effect.fn("TodoManagerTodos.release")(function* (actorId: number, todoId: number) {
        const actor = yield* actorOf(members, actorId);
        const current = yield* live(actorId, todoId);
        if (current.hold !== "open" || current.holderId === undefined) {
          return yield* invalid("Only a claimed todo can be released.");
        }
        if (!mayDo(actor, current) && !isManager(actor)) {
          return yield* forbidden("Only whoever claimed it, or a manager, can release it.");
        }
        const released = yield* todos.release(actorId, todoId).pipe(Effect.orDie);
        return yield* result(todoId)(released);
      }),

      calendar: Effect.fn("TodoManagerTodos.calendar")(function* (
        _actorId: number,
        from: LocalDate,
        to: LocalDate,
      ) {
        const day = yield* today;
        const dated = yield* todos.dated(from, to).pipe(Effect.orDie);
        return dated
          .filter((each) => !isExpired(each, day))
          .flatMap((each) => {
            const date = each.dueOn ?? each.expiresOn;
            return date === undefined
              ? []
              : [
                  new DatedTodo({
                    id: each.id,
                    title: each.title,
                    date,
                    dateKind: each.dueOn === undefined ? "expires" : "due",
                    ...(each.holderId === undefined ? {} : { holderId: each.holderId }),
                    upForGrabs: each.hold === "open" && each.holderId === undefined,
                    state: each.state,
                  }),
                ];
          });
      }),

      suggestions: Effect.fn("TodoManagerTodos.suggestions")(function* (actorId: number) {
        const all = yield* todos.suggestions(actorId).pipe(Effect.orDie);
        return new Suggestions({
          forMe: all.filter((each) => each.memberId === actorId).map(toSuggestion),
          sent: all
            .filter((each) => each.createdBy === actorId && each.memberId !== actorId)
            .map(toSuggestion),
        });
      }),

      suggest: Effect.fn("TodoManagerTodos.suggest")(function* (
        actorId: number,
        memberId: number,
        draft: SuggestionDraft,
      ) {
        const rejected = (message: string) =>
          new SuggestionRejected({ reason: "invalid", message });
        if (!(yield* activeMember(actorId))) {
          return yield* new SuggestionRejected({
            reason: "forbidden",
            message: "Only a member of the household can suggest a todo.",
          });
        }
        if (memberId === actorId) {
          return yield* rejected("Add it to your own todos instead.");
        }
        if (!(yield* activeMember(memberId))) {
          return yield* rejected("That member isn't in the household.");
        }
        const title = tidy(draft.title);
        if (!title) return yield* rejected("A suggestion needs a title.");
        const photos = yield* checkPhotos(draft.photos).pipe(
          Effect.mapError((error) => rejected(error.message)),
        );
        const note = draft.note?.trim();
        const made = yield* todos
          .suggest(
            actorId,
            memberId,
            new SuggestionDraftRecord({
              title,
              ...(note ? { note } : {}),
              ...(draft.dueOn === undefined ? {} : { dueOn: draft.dueOn }),
              photos,
            }),
          )
          .pipe(Effect.orDie);
        return toSuggestion(made);
      }),

      accept: Effect.fn("TodoManagerTodos.accept")(function* (
        actorId: number,
        suggestionId: number,
      ) {
        const accepted = yield* todos.accept(actorId, suggestionId).pipe(Effect.orDie);
        if (Option.isNone(accepted)) return yield* suggestionGone();
        return toTodo(accepted.value, yield* today);
      }),

      dismiss: Effect.fn("TodoManagerTodos.dismiss")(function* (
        actorId: number,
        suggestionId: number,
      ) {
        if (!(yield* todos.closeSuggestion(actorId, suggestionId).pipe(Effect.orDie))) {
          return yield* suggestionGone();
        }
      }),

      withdraw: Effect.fn("TodoManagerTodos.withdraw")(function* (
        actorId: number,
        suggestionId: number,
      ) {
        if (!(yield* todos.closeSuggestion(actorId, suggestionId).pipe(Effect.orDie))) {
          return yield* suggestionGone();
        }
      }),

      photo: Effect.fn("TodoManagerTodos.photo")(function* (actorId: number, photoId: number) {
        const found = yield* todos.photo(actorId, photoId).pipe(Effect.orDie);
        return Option.map(
          found,
          (photo) => new Photo({ contentType: photo.contentType, bytes: photo.bytes }),
        );
      }),
    };
  }),
);
