import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { ListDraft, type TodoList } from "@h4hkit/skippy-todo-manager-contract";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Header } from "@/components/header";
import { ErrorAlert, useChange } from "@/components/todos/use-change";
import { nameOf } from "@/lib/kitchen";
import { useSession } from "@/lib/session";
import { decode, encode } from "@/lib/wire";
import { AddListInput, addTodoList, getTodoLists, TodoListsView } from "@/server/todos";

/** The household's todo lists, and the member's private ones (FR-38–42). */
export const Route = createFileRoute("/lists/")({
  loader: async ({ context }) => ({ session: context.session, lists: await getTodoLists() }),
  component: Lists,
});

function Lists() {
  const data = Route.useLoaderData();
  const session = useSession(data.session);
  const me = session.member!;
  const lists: ReadonlyArray<TodoList> = useMemo(
    () => decode(TodoListsView, data.lists),
    [data.lists],
  );
  const { busy, error, change } = useChange();
  const [name, setName] = useState("");
  const [hidden, setHidden] = useState(false);
  const open = lists.filter((each) => !each.archived);
  const archived = lists.filter((each) => each.archived);

  const row = (list: TodoList) => (
    <li
      key={list.id}
      aria-label={list.name}
      className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm"
    >
      <Link
        to="/lists/$listId"
        params={{ listId: String(list.id) }}
        className="font-medium underline-offset-2 hover:underline"
      >
        {list.name}
      </Link>
      {list.private && <span className="rounded bg-muted px-1.5 py-0.5 text-xs">Private</span>}
      <span className="ml-auto text-xs text-muted-foreground">
        {list.left} left · made by {nameOf(session.members, list.createdBy)}
      </span>
    </li>
  );

  return (
    <div className="min-h-svh">
      <Header member={me} />
      <main className="grid max-w-3xl gap-4 p-4">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-semibold">Lists</h1>
          <Link to="/todos" className="ml-auto text-sm underline">
            Todos
          </Link>
        </div>
        <form
          aria-label="Add a list"
          className="flex flex-wrap items-end gap-2 rounded-lg border p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const draft = new ListDraft({ name, private: hidden });
            if (await change(() => addTodoList({ data: encode(AddListInput, { draft }) }))) {
              setName("");
              setHidden(false);
            }
          }}
        >
          <label className="grid min-w-48 flex-1 gap-1 text-sm">
            <span className="font-medium">New list</span>
            <Input
              aria-label="List name"
              placeholder="Packing for the trip"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
            Private (only I can see it)
          </label>
          <Button type="submit" disabled={busy || name.trim() === ""}>
            Add list
          </Button>
        </form>
        <ErrorAlert error={error} />
        {open.length === 0 ? (
          <p className="text-sm text-muted-foreground">No lists yet.</p>
        ) : (
          <ul aria-label="Lists" className="grid gap-1">
            {open.map(row)}
          </ul>
        )}
        {archived.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">
              Archived ({archived.length})
            </summary>
            <ul aria-label="Archived lists" className="mt-2 grid gap-1">
              {archived.map(row)}
            </ul>
          </details>
        )}
      </main>
    </div>
  );
}
