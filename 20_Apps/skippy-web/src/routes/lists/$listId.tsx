import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { ListDraft, type TodoList, TodoListDetail } from "@h4hkit/skippy-todo-manager-contract";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Header } from "@/components/header";
import { type Submitted, TodoForm } from "@/components/todos/todo-form";
import { TodoItem } from "@/components/todos/todo-item";
import { ErrorAlert, useChange } from "@/components/todos/use-change";
import { nameOf } from "@/lib/kitchen";
import { useSession } from "@/lib/session";
import { decode, encode } from "@/lib/wire";
import {
  AddTodoInput,
  addTodo,
  archiveTodoList,
  getTodoList,
  getTodoLists,
  removeTodoList,
  SuggestTodoInput,
  suggestTodo,
  TodoListsView,
  UpdateTodoListInput,
  updateTodoList,
} from "@/server/todos";

/**
 * One list and its todos, open first and then done (FR-39), with adding to it, renaming,
 * archiving and deleting it (FR-40–42).
 */
export const Route = createFileRoute("/lists/$listId")({
  loader: async ({ context, params }) => {
    const id = Number(params.listId);
    const [detail, lists] = await Promise.all([
      Number.isSafeInteger(id) && id > 0
        ? getTodoList({ data: { id } })
        : Promise.resolve({ ok: false as const, tag: "ListNotFound", message: "" }),
      getTodoLists(),
    ]);
    return { session: context.session, detail, lists };
  },
  component: ListPage,
});

function ListPage() {
  const data = Route.useLoaderData();
  const session = useSession(data.session);
  const me = session.member!;
  const lists: ReadonlyArray<TodoList> = useMemo(
    () => decode(TodoListsView, data.lists),
    [data.lists],
  );
  const detail = useMemo(
    () => (data.detail.ok ? decode(TodoListDetail, data.detail.value) : undefined),
    [data.detail],
  );
  return (
    <div className="min-h-svh">
      <Header member={me} />
      <main className="grid max-w-3xl gap-4 p-4">
        <Link to="/lists" className="text-sm underline">
          ← Lists
        </Link>
        {detail ? (
          <Detail detail={detail} lists={lists} session={session} />
        ) : (
          <p className="text-sm text-muted-foreground">That list no longer exists.</p>
        )}
      </main>
    </div>
  );
}

function Detail({
  detail,
  lists,
  session,
}: {
  detail: TodoListDetail;
  lists: ReadonlyArray<TodoList>;
  session: ReturnType<typeof useSession>;
}) {
  const me = session.member!;
  const { list, todos } = detail;
  const navigate = useNavigate();
  const { busy, error, change } = useChange();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(list.name);
  const [hidden, setHidden] = useState(list.private);
  const [deleting, setDeleting] = useState(false);
  // Its creator or a manager may change a shared list; a private one is only its creator's.
  const mayManage = list.createdBy === me.id || (!list.private && me.role === "manager");
  const open = todos.filter((todo) => todo.state === "open" || todo.state === "waiting");
  const finished = todos.filter((todo) => todo.state === "done" || todo.state === "missed");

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

  const remove = async (todosToo: "keep" | "remove") => {
    if (await change(() => removeTodoList({ data: { id: list.id, todos: todosToo } }))) {
      await navigate({ to: "/lists" });
    }
  };

  const item = (todo: (typeof todos)[number]) => (
    <TodoItem
      key={todo.id}
      todo={todo}
      me={me}
      members={session.members}
      lists={lists}
      busy={busy}
      change={change}
    />
  );

  return (
    <article aria-label={list.name} className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {renaming ? (
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const draft = new ListDraft({ name, private: hidden });
              if (
                await change(() =>
                  updateTodoList({
                    data: encode(UpdateTodoListInput, { id: list.id, draft }),
                  }),
                )
              ) {
                setRenaming(false);
              }
            }}
          >
            <Input
              aria-label="List name"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {list.createdBy === me.id && (
              <label className="flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  checked={hidden}
                  onChange={(e) => setHidden(e.target.checked)}
                />
                Private
              </label>
            )}
            <Button type="submit" size="sm" disabled={busy || name.trim() === ""}>
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(false)}>
              Cancel
            </Button>
          </form>
        ) : (
          <h1 className="text-lg font-semibold">{list.name}</h1>
        )}
        {list.private && <span className="rounded bg-muted px-1.5 py-0.5 text-xs">Private</span>}
        {list.archived && <span className="rounded bg-muted px-1.5 py-0.5 text-xs">Archived</span>}
        <span className="text-xs text-muted-foreground">
          {list.left} left · made by {nameOf(session.members, list.createdBy)}
        </span>
        {mayManage && !renaming && (
          <span className="ml-auto flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setRenaming(true)}>
              Change
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                change(() => archiveTodoList({ data: { id: list.id, archived: !list.archived } }))
              }
            >
              {list.archived ? "Unarchive" : "Archive"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDeleting(true)}>
              Delete list
            </Button>
          </span>
        )}
      </div>
      {deleting && (
        <div
          role="alertdialog"
          aria-label="Delete the list"
          className="grid gap-2 rounded-lg border border-destructive/50 p-3 text-sm"
        >
          <p>
            Delete “{list.name}”?{" "}
            {list.private && todos.length > 0
              ? "Its todos will stay on no list, where everyone can see them, unless you delete them too."
              : "Its todos stay, on no list."}
          </p>
          <div className="flex gap-2">
            <Button variant="destructive" size="sm" disabled={busy} onClick={() => remove("keep")}>
              Delete the list, keep its todos
            </Button>
            {list.private && todos.length > 0 && (
              <Button
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => remove("remove")}
              >
                Delete the list and its todos
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      <ErrorAlert error={error} />
      {!list.archived && (
        <TodoForm
          me={me}
          members={session.members}
          lists={lists}
          listId={list.id}
          busy={busy}
          onSubmit={submit}
        />
      )}
      {todos.length === 0 && (
        <p className="text-sm text-muted-foreground">Nothing on this list yet.</p>
      )}
      <ul aria-label="Open" className="grid gap-1">
        {open.map(item)}
      </ul>
      {finished.length > 0 && (
        <section aria-label="Done" className="grid gap-1">
          <h2 className="text-sm font-semibold">Done</h2>
          <ul className="grid gap-1">{finished.map(item)}</ul>
        </section>
      )}
    </article>
  );
}
