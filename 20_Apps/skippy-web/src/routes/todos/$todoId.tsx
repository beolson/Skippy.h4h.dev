import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import type { Todo, TodoList } from "@h4hkit/skippy-todo-manager-contract";
import { Todo as TodoSchema } from "@h4hkit/skippy-todo-manager-contract";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Header } from "@/components/header";
import { type Submitted, TodoForm } from "@/components/todos/todo-form";
import { TodoItem } from "@/components/todos/todo-item";
import { photoUrl } from "@/components/todos/todo-photos";
import { ErrorAlert, useChange } from "@/components/todos/use-change";
import { dayLabel, nameOf, today } from "@/lib/kitchen";
import { useSession } from "@/lib/session";
import { mayChange, money, parseMoney } from "@/lib/todos";
import { decode, encode } from "@/lib/wire";
import {
  getTodo,
  getTodoLists,
  reassignTodo,
  removeTodo,
  reofferTodo,
  setReward,
  TodoListsView,
  UpdateTodoInput,
  updateTodo,
} from "@/server/todos";

/** One todo, opened from the board, a list or the calendar (FR-44): all it holds, and every action. */
export const Route = createFileRoute("/todos/$todoId")({
  loader: async ({ context, params }) => {
    const id = Number(params.todoId);
    const [todo, lists] = await Promise.all([
      Number.isSafeInteger(id) && id > 0
        ? getTodo({ data: { id } })
        : Promise.resolve({ ok: false as const, tag: "TodoNotFound", message: "" }),
      getTodoLists(),
    ]);
    return { session: context.session, todo, lists };
  },
  component: TodoPage,
});

function TodoPage() {
  const data = Route.useLoaderData();
  const session = useSession(data.session);
  const me = session.member!;
  const lists: ReadonlyArray<TodoList> = useMemo(
    () => decode(TodoListsView, data.lists),
    [data.lists],
  );
  const todo: Todo | undefined = useMemo(
    () => (data.todo.ok ? decode(TodoSchema, data.todo.value) : undefined),
    [data.todo],
  );
  return (
    <div className="min-h-svh">
      <Header member={me} />
      <main className="grid max-w-3xl gap-4 p-4">
        <Link to="/todos" className="text-sm underline">
          ← Todos
        </Link>
        {todo ? (
          <Details todo={todo} lists={lists} session={session} />
        ) : (
          <p className="text-sm text-muted-foreground">That todo no longer exists.</p>
        )}
      </main>
    </div>
  );
}

function Details({
  todo,
  lists,
  session,
}: {
  todo: Todo;
  lists: ReadonlyArray<TodoList>;
  session: ReturnType<typeof useSession>;
}) {
  const me = session.member!;
  const isManager = me.role === "manager";
  const navigate = useNavigate();
  const { busy, error, change } = useChange();
  const [editing, setEditing] = useState(false);
  const [reassignTo, setReassignTo] = useState("");
  const [reward, setRewardText] = useState(
    todo.reward === undefined ? "" : (todo.reward / 100).toFixed(2),
  );
  const [newDate, setNewDate] = useState("");
  const seen = { id: todo.id, seen: todo.version };
  const list = lists.find((each) => each.id === todo.listId);
  const editable = mayChange(me, todo);

  const save = (submitted: Submitted) =>
    submitted.kind !== "edit"
      ? Promise.resolve(false)
      : change(
          () =>
            updateTodo({
              data: encode(UpdateTodoInput, {
                id: todo.id,
                seen: todo.version,
                draft: submitted.draft,
                scope: submitted.scope,
              }),
            }),
          // Someone else changed it first: close the editor, to show it as it is now (FR-8).
          { onStale: () => setEditing(false) },
        ).then((ok) => {
          if (ok) setEditing(false);
          return ok;
        });

  const remove = async (scope: "one" | "later") => {
    if (await change(() => removeTodo({ data: { ...seen, scope } }))) {
      await navigate({ to: "/todos" });
    }
  };

  return (
    <article aria-label={todo.title} className="grid gap-3">
      <ErrorAlert error={error} />
      {editing ? (
        <TodoForm
          me={me}
          members={session.members}
          lists={lists}
          todo={todo}
          busy={busy}
          onSubmit={save}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <>
          <ul className="grid">
            <TodoItem
              todo={todo}
              me={me}
              members={session.members}
              lists={lists}
              busy={busy}
              change={change}
            />
          </ul>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {todo.note && (
              <>
                <dt className="text-muted-foreground">Note</dt>
                <dd className="whitespace-pre-wrap">{todo.note}</dd>
              </>
            )}
            {list && (
              <>
                <dt className="text-muted-foreground">List</dt>
                <dd>
                  <Link
                    to="/lists/$listId"
                    params={{ listId: String(list.id) }}
                    className="underline"
                  >
                    {list.name}
                  </Link>
                </dd>
              </>
            )}
            {todo.reward !== undefined && (
              <>
                <dt className="text-muted-foreground">Reward</dt>
                <dd>{money(todo.reward)}</dd>
              </>
            )}
            {todo.occursOn && (
              <>
                <dt className="text-muted-foreground">Occurrence</dt>
                <dd>{dayLabel(todo.occursOn)}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Made by</dt>
            <dd>{nameOf(session.members, todo.createdBy)}</dd>
          </dl>
          {todo.photoIds.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {todo.photoIds.map((photoId, index) => (
                <a key={photoId} href={photoUrl(photoId)} target="_blank" rel="noreferrer">
                  <img
                    src={photoUrl(photoId)}
                    alt={`Photo ${index + 1} of ${todo.title}`}
                    className="max-h-48 rounded"
                  />
                </a>
              ))}
            </div>
          )}
        </>
      )}

      {!editing && editable && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setEditing(true)}>
            Change
          </Button>
          {todo.repeat ? (
            <>
              <Button variant="ghost" disabled={busy} onClick={() => remove("one")}>
                Delete this one
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => remove("later")}>
                Delete this and all later ones
              </Button>
            </>
          ) : (
            <Button variant="ghost" disabled={busy} onClick={() => remove("one")}>
              Delete
            </Button>
          )}
        </div>
      )}

      {isManager && todo.hold !== "own" && !todo.approved && (
        <section aria-label="Manager actions" className="grid gap-2 rounded-lg border p-3 text-sm">
          <h2 className="font-semibold">Manager</h2>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!reassignTo) return;
              void change(() => reassignTodo({ data: { ...seen, memberId: Number(reassignTo) } }));
            }}
          >
            <select
              aria-label="Assign to"
              className="h-8 rounded-md border bg-background px-2 text-sm"
              value={reassignTo}
              onChange={(e) => setReassignTo(e.target.value)}
            >
              <option value="">Assign to…</option>
              {session.active.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.displayName}
                </option>
              ))}
            </select>
            <Button type="submit" size="sm" variant="outline" disabled={busy || !reassignTo}>
              {todo.hold === "assigned" ? "Reassign" : "Assign"}
            </Button>
          </form>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const cents = reward.trim() ? parseMoney(reward) : undefined;
              void change(() =>
                setReward({ data: { ...seen, ...(cents === undefined ? {} : { amount: cents }) } }),
              );
            }}
          >
            <label className="grid gap-1">
              <span>Reward ($), empty for none</span>
              <Input
                aria-label="Reward"
                inputMode="decimal"
                className="w-28"
                value={reward}
                onChange={(e) => setRewardText(e.target.value)}
              />
            </label>
            <Button type="submit" size="sm" variant="outline" disabled={busy}>
              Set reward
            </Button>
          </form>
          {todo.expired && (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void change(() => reofferTodo({ data: { id: todo.id, expiresOn: newDate } }));
              }}
            >
              <label className="grid gap-1">
                <span>New expire-by date</span>
                <Input
                  aria-label="New expire-by date"
                  type="date"
                  min={today()}
                  className="w-40"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                />
              </label>
              <Button type="submit" size="sm" variant="outline" disabled={busy || !newDate}>
                Offer again
              </Button>
            </form>
          )}
        </section>
      )}
    </article>
  );
}
