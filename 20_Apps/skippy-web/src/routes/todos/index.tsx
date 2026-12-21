import { Button } from "@h4hkit/skippy-ui/components/button";
import type { Suggestion, Todo, TodoList } from "@h4hkit/skippy-todo-manager-contract";
import { Suggestions, TodoBoard } from "@h4hkit/skippy-todo-manager-contract";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useRef } from "react";
import { Header } from "@/components/header";
import { type Submitted, TodoForm } from "@/components/todos/todo-form";
import { TodoItem } from "@/components/todos/todo-item";
import { TodoPhotos } from "@/components/todos/todo-photos";
import { ErrorAlert, useChange } from "@/components/todos/use-change";
import { dayLabel, nameOf } from "@/lib/kitchen";
import { useSession } from "@/lib/session";
import { decode, encode } from "@/lib/wire";
import {
  acceptTodoSuggestion,
  AddTodoInput,
  addTodo,
  dismissTodoSuggestion,
  getDeletedTodos,
  getTodoBoard,
  getTodoLists,
  getTodoSuggestions,
  restoreTodo,
  SuggestTodoInput,
  suggestTodo,
  TodoListsView,
  TodosView,
  withdrawTodoSuggestion,
} from "@/server/todos";

type Search = { member?: number; done?: boolean };

/**
 * A member's todos (FR-2): their own, assigned and claimed together, with up for grabs, what has
 * expired, suggestions waiting for them, and what they can restore. Any member's can be viewed
 * (FR-3), and the done ones (FR-5).
 */
export const Route = createFileRoute("/todos/")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search.member === "number" ? { member: search.member } : {}),
    ...(search.done === true ? { done: true } : {}),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    const [board, suggestions, lists, deleted] = await Promise.all([
      getTodoBoard({
        data: { done: deps.done ?? false, ...(deps.member ? { memberId: deps.member } : {}) },
      }),
      getTodoSuggestions(),
      getTodoLists(),
      getDeletedTodos(),
    ]);
    return { session: context.session, board, suggestions, lists, deleted };
  },
  component: Todos,
});

function Todos() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const session = useSession(data.session);
  const me = session.member!;
  const board = useMemo(() => decode(TodoBoard, data.board), [data.board]);
  const suggestions = useMemo(() => decode(Suggestions, data.suggestions), [data.suggestions]);
  const lists: ReadonlyArray<TodoList> = useMemo(
    () => decode(TodoListsView, data.lists),
    [data.lists],
  );
  const deleted: ReadonlyArray<Todo> = useMemo(
    () => decode(TodosView, data.deleted),
    [data.deleted],
  );
  const { busy, error, change } = useChange();
  const formRef = useRef<HTMLDivElement>(null);

  const whose = search.member ?? me.id;
  const mine = whose === me.id;
  const whoseName = mine ? "Your" : `${nameOf(session.members, whose)}'s`;
  const done = search.done ?? false;

  const submit = (submitted: Submitted) =>
    change(() =>
      submitted.kind === "suggest"
        ? suggestTodo({
            data: encode(SuggestTodoInput, {
              memberId: submitted.memberId,
              draft: submitted.draft,
            }),
          })
        : submitted.kind === "edit"
          ? Promise.resolve({ ok: true as const, value: null })
          : addTodo({
              data: encode(AddTodoInput, {
                kind: submitted.kind,
                ...(submitted.kind === "assign" ? { memberId: submitted.memberId } : {}),
                draft: submitted.draft,
              }),
            }),
    );

  const item = (todo: Todo, showHolder = !mine) => (
    <TodoItem
      key={todo.id}
      todo={todo}
      me={me}
      members={session.members}
      lists={lists}
      busy={busy}
      change={change}
      showHolder={showHolder || todo.hold !== "own"}
    />
  );

  return (
    <div className="min-h-svh">
      <Header member={me} />
      <main className="grid max-w-4xl gap-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold">{whoseName} todos</h1>
          <select
            aria-label="Whose todos"
            className="h-8 rounded-md border bg-background px-2 text-sm"
            value={whose}
            onChange={(e) =>
              navigate({
                search: {
                  ...(Number(e.target.value) === me.id ? {} : { member: Number(e.target.value) }),
                  ...(done ? { done } : {}),
                },
              })
            }
          >
            {session.active.map((each) => (
              <option key={each.id} value={each.id}>
                {each.id === me.id ? "Mine" : each.displayName}
              </option>
            ))}
          </select>
          <nav className="flex gap-1 text-sm" aria-label="Open or done">
            <Link
              to="/todos"
              search={search.member ? { member: search.member } : {}}
              className={`rounded px-2 py-1 ${done ? "" : "bg-muted font-medium"}`}
            >
              To do
            </Link>
            <Link
              to="/todos"
              search={{ ...(search.member ? { member: search.member } : {}), done: true }}
              className={`rounded px-2 py-1 ${done ? "bg-muted font-medium" : ""}`}
            >
              Done
            </Link>
          </nav>
          <span className="ml-auto flex gap-3 text-sm">
            <Link to="/lists" className="underline">
              Lists
            </Link>
            <Link to="/rewards" className="underline">
              {me.role === "manager" ? "Rewards and balances" : "My balance"}
            </Link>
          </span>
        </div>

        <div ref={formRef}>
          <TodoForm me={me} members={session.members} lists={lists} busy={busy} onSubmit={submit} />
        </div>
        <ErrorAlert error={error} />

        {suggestions.forMe.length > 0 && (
          <section aria-label="Suggested to you" className="grid gap-2">
            <h2 className="font-semibold">Suggested to you</h2>
            <ul className="grid gap-1">
              {suggestions.forMe.map((suggestion) => (
                <SuggestionRow key={suggestion.id} suggestion={suggestion}>
                  <span className="text-xs text-muted-foreground">
                    from {nameOf(session.members, suggestion.suggestedBy)}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      change(() => acceptTodoSuggestion({ data: { id: suggestion.id } }))
                    }
                  >
                    Accept
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      change(() => dismissTodoSuggestion({ data: { id: suggestion.id } }))
                    }
                  >
                    Dismiss
                  </Button>
                </SuggestionRow>
              ))}
            </ul>
          </section>
        )}

        <section aria-label={done ? "Done" : `${whoseName} todos`} className="grid gap-2">
          <h2 className="font-semibold">{done ? "Done" : mine ? "To do" : `${whoseName} todos`}</h2>
          {board.todos.length === 0 &&
            (done ? (
              <p className="text-sm text-muted-foreground">Nothing done yet.</p>
            ) : (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>{mine ? "You have nothing to do." : "Nothing to do."}</span>
                {mine && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => formRef.current?.querySelector("input")?.focus()}
                  >
                    Add a todo
                  </Button>
                )}
              </div>
            ))}
          <ul className="grid gap-1">{board.todos.map((todo) => item(todo))}</ul>
        </section>

        {!done && (
          <section aria-label="Up for grabs" className="grid gap-2">
            <h2 className="font-semibold">Up for grabs</h2>
            {board.upForGrabs.length === 0 && (
              <p className="text-sm text-muted-foreground">Nothing up for grabs.</p>
            )}
            <ul className="grid gap-1">{board.upForGrabs.map((todo) => item(todo, true))}</ul>
          </section>
        )}

        {!done && board.expired.length > 0 && (
          <section aria-label="Expired" className="grid gap-2">
            <h2 className="font-semibold">Expired</h2>
            <p className="text-xs text-muted-foreground">
              Not checked off by their expire-by date.
              {me.role === "manager" ? " Open one to offer it again with a new date." : ""}
            </p>
            <ul className="grid gap-1">{board.expired.map((todo) => item(todo, true))}</ul>
          </section>
        )}

        {mine && suggestions.sent.length > 0 && (
          <section aria-label="Your suggestions" className="grid gap-2">
            <h2 className="font-semibold">Your suggestions, still waiting</h2>
            <ul className="grid gap-1">
              {suggestions.sent.map((suggestion) => (
                <SuggestionRow key={suggestion.id} suggestion={suggestion}>
                  <span className="text-xs text-muted-foreground">
                    to {nameOf(session.members, suggestion.memberId)}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      change(() => withdrawTodoSuggestion({ data: { id: suggestion.id } }))
                    }
                  >
                    Withdraw
                  </Button>
                </SuggestionRow>
              ))}
            </ul>
          </section>
        )}

        {deleted.length > 0 && (
          <details className="grid gap-2">
            <summary className="cursor-pointer text-sm font-semibold">
              Recently deleted ({deleted.length})
            </summary>
            <p className="text-xs text-muted-foreground">
              Deleted todos can be restored for 30 days.
            </p>
            <ul aria-label="Recently deleted" className="grid gap-1">
              {deleted.map((todo) => (
                <li
                  key={todo.id}
                  aria-label={todo.title}
                  className="flex items-center gap-2 rounded-md border p-2 text-sm"
                >
                  <span className="text-muted-foreground line-through">{todo.title}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto"
                    disabled={busy}
                    onClick={() => change(() => restoreTodo({ data: { id: todo.id } }))}
                  >
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </main>
    </div>
  );
}

/** A suggestion, waiting apart from the todos (FR-33). */
function SuggestionRow({
  suggestion,
  children,
}: {
  suggestion: Suggestion;
  children: React.ReactNode;
}) {
  return (
    <li
      aria-label={suggestion.title}
      className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-2 text-sm"
    >
      <span className="font-medium">{suggestion.title}</span>
      {suggestion.dueOn && <span>due {dayLabel(suggestion.dueOn)}</span>}
      {suggestion.note && <span className="text-muted-foreground">“{suggestion.note}”</span>}
      <TodoPhotos photoIds={suggestion.photoIds} title={suggestion.title} />
      <span className="ml-auto flex items-center gap-1">{children}</span>
    </li>
  );
}
