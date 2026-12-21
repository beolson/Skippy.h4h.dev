import {
  Balance,
  DatedTodo,
  LedgerEntry,
  ListDraft,
  LocalDate,
  Money,
  RepeatScope,
  SendBack,
  Suggestion,
  SuggestionDraft,
  Suggestions,
  Todo,
  TodoBoard,
  TodoDraft,
  TodoList,
  TodoListDetail,
  TodoManagerLists,
  TodoManagerRewards,
  TodoManagerTodos,
  TodoQuery,
} from "@h4hkit/skippy-todo-manager-contract";
import { createServerFn } from "@tanstack/react-start";
import { Effect, Option, Schema } from "effect";
import { encode } from "@/lib/wire";
import { answer, input, json, memberIdOf } from "./functions";
import { run } from "./runtime";

/**
 * The todos' server functions: a member's todos, suggestions, lists, and rewards and balances.
 * Each is a client of one todo manager service; every one needs a signed-in member, and the
 * managers check who may do what. Each is written out: the compiler only turns a top-level
 * createServerFn into a call to the server.
 */

const Id = Schema.Struct({ id: Schema.Int });
const Seen = Schema.Struct({ id: Schema.Int, seen: Schema.Int });

// Todos ------------------------------------------------------------------------------------------

export const getTodoBoard = createServerFn({ method: "GET" })
  .validator(input(TodoQuery))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        TodoManagerTodos.use((m) => m.list(actor, data)).pipe(
          Effect.map((board) => encode(TodoBoard, board)),
        ),
      ),
    ),
  );

export const getTodo = createServerFn({ method: "GET" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerTodos.use((m) => m.get(actor, data.id)),
        ),
      ),
    ),
  );

/** Who a new todo is for: the member's own, assigned to a member, or up for grabs. */
export const AddTodoInput = Schema.Struct({
  kind: Schema.Literals(["own", "assign", "post"]),
  memberId: Schema.optional(Schema.Int),
  draft: TodoDraft,
});

export const addTodo = createServerFn({ method: "POST" })
  .validator(json(AddTodoInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerTodos.use((m) =>
            data.kind === "assign"
              ? m.assign(actor, data.memberId ?? 0, data.draft)
              : data.kind === "post"
                ? m.post(actor, data.draft)
                : m.add(actor, data.draft),
          ),
        ),
      ),
    ),
  );

export const UpdateTodoInput = Schema.Struct({
  id: Schema.Int,
  seen: Schema.Int,
  draft: TodoDraft,
  scope: RepeatScope,
});

export const updateTodo = createServerFn({ method: "POST" })
  .validator(json(UpdateTodoInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerTodos.use((m) => m.update(actor, data.id, data.seen, data.draft, data.scope)),
        ),
      ),
    ),
  );

export const checkOffTodo = createServerFn({ method: "POST" })
  .validator(input(Seen))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerTodos.use((m) => m.checkOff(actor, data.id, data.seen)),
        ),
      ),
    ),
  );

export const uncheckTodo = createServerFn({ method: "POST" })
  .validator(input(Seen))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerTodos.use((m) => m.uncheck(actor, data.id, data.seen)),
        ),
      ),
    ),
  );

export const RemoveTodoInput = Schema.Struct({
  id: Schema.Int,
  seen: Schema.Int,
  scope: RepeatScope,
});

export const removeTodo = createServerFn({ method: "POST" })
  .validator(input(RemoveTodoInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Schema.Void,
          TodoManagerTodos.use((m) => m.remove(actor, data.id, data.seen, data.scope)),
        ),
      ),
    ),
  );

export const TodosView = Schema.Array(Todo);

export const getDeletedTodos = createServerFn({ method: "GET" }).handler(({ context }) =>
  run(
    Effect.flatMap(memberIdOf(context), (actor) =>
      TodoManagerTodos.use((m) => m.deleted(actor)).pipe(
        Effect.map((todos) => encode(TodosView, todos)),
      ),
    ),
  ),
);

export const restoreTodo = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerTodos.use((m) => m.restore(actor, data.id)),
        ),
      ),
    ),
  );

export const reassignTodo = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ id: Schema.Int, seen: Schema.Int, memberId: Schema.Int })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerTodos.use((m) => m.reassign(actor, data.id, data.seen, data.memberId)),
        ),
      ),
    ),
  );

export const reofferTodo = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ id: Schema.Int, expiresOn: LocalDate })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerTodos.use((m) => m.reoffer(actor, data.id, data.expiresOn)),
        ),
      ),
    ),
  );

export const claimTodo = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerTodos.use((m) => m.claim(actor, data.id)),
        ),
      ),
    ),
  );

export const releaseTodo = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerTodos.use((m) => m.release(actor, data.id)),
        ),
      ),
    ),
  );

export const DatedTodosView = Schema.Array(DatedTodo);

/** The calendar's dated todos (FR-43). */
export const getDatedTodos = createServerFn({ method: "GET" })
  .validator(input(Schema.Struct({ from: LocalDate, to: LocalDate })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        TodoManagerTodos.use((m) => m.calendar(actor, data.from, data.to)).pipe(
          Effect.map((todos) => encode(DatedTodosView, todos)),
        ),
      ),
    ),
  );

// Suggestions ------------------------------------------------------------------------------------

export const getTodoSuggestions = createServerFn({ method: "GET" }).handler(({ context }) =>
  run(
    Effect.flatMap(memberIdOf(context), (actor) =>
      TodoManagerTodos.use((m) => m.suggestions(actor)).pipe(
        Effect.map((suggestions) => encode(Suggestions, suggestions)),
      ),
    ),
  ),
);

export const SuggestTodoInput = Schema.Struct({ memberId: Schema.Int, draft: SuggestionDraft });

export const suggestTodo = createServerFn({ method: "POST" })
  .validator(json(SuggestTodoInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Suggestion,
          TodoManagerTodos.use((m) => m.suggest(actor, data.memberId, data.draft)),
        ),
      ),
    ),
  );

export const acceptTodoSuggestion = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerTodos.use((m) => m.accept(actor, data.id)),
        ),
      ),
    ),
  );

export const dismissTodoSuggestion = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Schema.Void,
          TodoManagerTodos.use((m) => m.dismiss(actor, data.id)),
        ),
      ),
    ),
  );

export const withdrawTodoSuggestion = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Schema.Void,
          TodoManagerTodos.use((m) => m.withdraw(actor, data.id)),
        ),
      ),
    ),
  );

// Lists ------------------------------------------------------------------------------------------

export const TodoListsView = Schema.Array(TodoList);

export const getTodoLists = createServerFn({ method: "GET" }).handler(({ context }) =>
  run(
    Effect.flatMap(memberIdOf(context), (actor) =>
      TodoManagerLists.use((m) => m.list(actor)).pipe(
        Effect.map((lists) => encode(TodoListsView, lists)),
      ),
    ),
  ),
);

export const getTodoList = createServerFn({ method: "GET" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          TodoListDetail,
          TodoManagerLists.use((m) => m.get(actor, data.id)),
        ),
      ),
    ),
  );

export const AddListInput = Schema.Struct({ draft: ListDraft });

export const addTodoList = createServerFn({ method: "POST" })
  .validator(json(AddListInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          TodoList,
          TodoManagerLists.use((m) => m.add(actor, data.draft)),
        ),
      ),
    ),
  );

export const UpdateTodoListInput = Schema.Struct({ id: Schema.Int, draft: ListDraft });

export const updateTodoList = createServerFn({ method: "POST" })
  .validator(json(UpdateTodoListInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          TodoList,
          TodoManagerLists.use((m) => m.update(actor, data.id, data.draft)),
        ),
      ),
    ),
  );

export const archiveTodoList = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ id: Schema.Int, archived: Schema.Boolean })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          TodoList,
          TodoManagerLists.use((m) =>
            data.archived ? m.archive(actor, data.id) : m.unarchive(actor, data.id),
          ),
        ),
      ),
    ),
  );

export const removeTodoList = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ id: Schema.Int, todos: Schema.Literals(["keep", "remove"]) })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Schema.Void,
          TodoManagerLists.use((m) => m.remove(actor, data.id, data.todos)),
        ),
      ),
    ),
  );

// Rewards and balances ---------------------------------------------------------------------------

export const setReward = createServerFn({ method: "POST" })
  .validator(
    input(Schema.Struct({ id: Schema.Int, seen: Schema.Int, amount: Schema.optional(Money) })),
  )
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerRewards.use((m) =>
            m.reward(actor, data.id, data.seen, Option.fromUndefinedOr(data.amount)),
          ),
        ),
      ),
    ),
  );

export const getWaiting = createServerFn({ method: "GET" }).handler(({ context }) =>
  run(
    Effect.flatMap(memberIdOf(context), (actor) =>
      answer(
        TodosView,
        TodoManagerRewards.use((m) => m.waiting(actor)),
      ),
    ),
  ),
);

export const approveTodo = createServerFn({ method: "POST" })
  .validator(input(Seen))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerRewards.use((m) => m.approve(actor, data.id, data.seen)),
        ),
      ),
    ),
  );

export const SendBackInput = Schema.Struct({ id: Schema.Int, seen: Schema.Int, back: SendBack });

export const sendBackTodo = createServerFn({ method: "POST" })
  .validator(json(SendBackInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Todo,
          TodoManagerRewards.use((m) => m.sendBack(actor, data.id, data.seen, data.back)),
        ),
      ),
    ),
  );

export const BalancesView = Schema.Array(Balance);

export const getBalances = createServerFn({ method: "GET" }).handler(({ context }) =>
  run(
    Effect.flatMap(memberIdOf(context), (actor) =>
      TodoManagerRewards.use((m) => m.balances(actor)).pipe(
        Effect.map((balances) => encode(BalancesView, balances)),
      ),
    ),
  ),
);

export const EntriesView = Schema.Array(LedgerEntry);

export const getEntries = createServerFn({ method: "GET" })
  .validator(input(Schema.Struct({ memberId: Schema.Int })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          EntriesView,
          TodoManagerRewards.use((m) => m.entries(actor, data.memberId)),
        ),
      ),
    ),
  );

export const RecordEntryInput = Schema.Struct({
  kind: Schema.Literals(["payment", "adjustment"]),
  memberId: Schema.Int,
  amount: Money,
  note: Schema.String.check(Schema.isMaxLength(500)),
});

export const recordEntry = createServerFn({ method: "POST" })
  .validator(input(RecordEntryInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          LedgerEntry,
          TodoManagerRewards.use((m) =>
            data.kind === "payment"
              ? m.pay(actor, data.memberId, data.amount, data.note)
              : m.adjust(actor, data.memberId, data.amount, data.note),
          ),
        ),
      ),
    ),
  );
