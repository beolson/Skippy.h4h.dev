import type { Member } from "@h4hkit/skippy-account-manager-contract";
import { Button } from "@h4hkit/skippy-ui/components/button";
import type { Todo, TodoList } from "@h4hkit/skippy-todo-manager-contract";
import { Link } from "@tanstack/react-router";
import { MemberSwatch } from "@/components/member-swatch";
import { dayLabel, momentLabel, nameOf } from "@/lib/kitchen";
import { mayDo, money, repeatLabel } from "@/lib/todos";
import type { Outcome } from "@/lib/wire";
import { claimTodo, checkOffTodo, releaseTodo, uncheckTodo } from "@/server/todos";
import { TodoPhotos } from "./todo-photos";

/** A small label beside a todo's title. */
function Tag({ children, tone }: { children: React.ReactNode; tone?: "warn" | "good" }) {
  const colors =
    tone === "warn"
      ? "bg-destructive/10 text-destructive"
      : tone === "good"
        ? "bg-emerald-100 text-emerald-900"
        : "bg-muted text-muted-foreground";
  return <span className={`rounded px-1.5 py-0.5 text-xs ${colors}`}>{children}</span>;
}

/** Who has it, in words: theirs, assigned by a manager, up for grabs, or claimed. */
const holding = (todo: Todo, members: ReadonlyArray<Member>) => {
  const holder = nameOf(members, todo.holderId);
  switch (todo.hold) {
    case "own":
      return holder;
    case "assigned":
      return `${holder}, assigned by ${nameOf(members, todo.assignedBy)}`;
    case "open":
      return todo.holderId === undefined
        ? `Up for grabs, from ${nameOf(members, todo.createdBy)}`
        : `${holder}, claimed`;
  }
};

/**
 * One todo: its title (which opens it), dates, reward, state and who has it, with what the member
 * can do right here: check it off or uncheck it, claim it or release it. The rest is on its page.
 */
export function TodoItem({
  todo,
  me,
  members,
  lists,
  busy,
  change,
  showHolder = true,
}: {
  todo: Todo;
  me: Member;
  members: ReadonlyArray<Member>;
  lists: ReadonlyArray<TodoList>;
  busy: boolean;
  change: (run: () => Promise<Outcome<unknown>>) => Promise<boolean>;
  showHolder?: boolean;
}) {
  const holder = members.find((each) => each.id === todo.holderId);
  const list = lists.find((each) => each.id === todo.listId);
  const finished = todo.state === "done" || todo.state === "missed";
  const unclaimed = todo.hold === "open" && todo.holderId === undefined;
  const seen = { id: todo.id, seen: todo.version };
  return (
    <li
      aria-label={todo.title}
      className={`flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm ${todo.overdue ? "border-destructive/50" : ""}`}
    >
      {mayDo(me, todo) && todo.state === "open" && !todo.expired && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => change(() => checkOffTodo({ data: seen }))}
        >
          Check off
        </Button>
      )}
      {mayDo(me, todo) && (todo.state === "done" || todo.state === "waiting") && !todo.approved && (
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => change(() => uncheckTodo({ data: seen }))}
        >
          Uncheck
        </Button>
      )}
      {unclaimed && todo.state === "open" && !todo.expired && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => change(() => claimTodo({ data: { id: todo.id } }))}
        >
          Claim
        </Button>
      )}
      <Link
        to="/todos/$todoId"
        params={{ todoId: String(todo.id) }}
        className={`font-medium underline-offset-2 hover:underline ${finished ? "text-muted-foreground line-through" : ""}`}
      >
        {todo.title}
      </Link>
      {todo.overdue && <Tag tone="warn">Overdue</Tag>}
      {todo.expired && <Tag tone="warn">Expired</Tag>}
      {todo.dueOn && <Tag>Due {dayLabel(todo.dueOn)}</Tag>}
      {todo.expiresOn && <Tag>Expires after {dayLabel(todo.expiresOn)}</Tag>}
      {todo.reward !== undefined && <Tag tone="good">{money(todo.reward)}</Tag>}
      {todo.state === "waiting" && <Tag>Waiting for approval</Tag>}
      {todo.state === "missed" && <Tag tone="warn">Missed</Tag>}
      {todo.approved && <Tag tone="good">Approved</Tag>}
      {todo.repeat && <Tag>{repeatLabel(todo.repeat)}</Tag>}
      {list && <Tag>{list.name}</Tag>}
      {todo.sentBackReason && todo.state === "open" && (
        <Tag tone="warn">Sent back: {todo.sentBackReason}</Tag>
      )}
      <TodoPhotos photoIds={todo.photoIds} title={todo.title} />
      <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
        {showHolder && holder && <MemberSwatch member={holder} />}
        {showHolder && holding(todo, members)}
        {finished && todo.doneAt && (
          <span>
            · done by {nameOf(members, todo.doneBy)}, {momentLabel(todo.doneAt)}
          </span>
        )}
        {todo.state === "missed" && todo.occursOn && <span>· {dayLabel(todo.occursOn)}</span>}
      </span>
      {todo.hold === "open" &&
        todo.holderId !== undefined &&
        todo.state === "open" &&
        (mayDo(me, todo) || me.role === "manager") && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => change(() => releaseTodo({ data: { id: todo.id } }))}
          >
            Release
          </Button>
        )}
    </li>
  );
}
