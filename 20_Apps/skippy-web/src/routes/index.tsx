import { Button } from "@h4hkit/skippy-ui/components/button";
import type { CalendarEvent } from "@h4hkit/skippy-calendar-manager-contract";
import type { PlannedMeal } from "@h4hkit/skippy-kitchen-manager-contract";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { EventEditor } from "@/components/event-editor";
import { Header } from "@/components/header";
import { MemberSwatch } from "@/components/member-swatch";
import { edgeStyle } from "@/lib/colors";
import { useSession } from "@/lib/session";
import { addDays, dayKey, onDay, parseDay, startOfWeek, timeLabel } from "@/lib/time";
import { decode } from "@/lib/wire";
import { EventsView, getEvents } from "@/server/functions";
import { getMeals, MealsView } from "@/server/kitchen";
import type { DatedTodo } from "@h4hkit/skippy-todo-manager-contract";
import { DatedTodosView, getDatedTodos } from "@/server/todos";

type Search = { week?: string; members?: string; deleted?: boolean; hideTodos?: boolean };

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.week)
      ? { week: search.week }
      : {}),
    ...(typeof search.members === "string" && search.members !== ""
      ? { members: search.members }
      : {}),
    ...(search.deleted === true ? { deleted: true } : {}),
    ...(search.hideTodos === true ? { hideTodos: true } : {}),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context }) => {
    const session = context.session;
    const week = deps.week ? parseDay(deps.week) : startOfWeek(new Date());
    // A day either side, for all-day events and zones far from UTC; each day filters its own.
    const meals = getMeals({ data: { from: dayKey(week), to: dayKey(addDays(week, 6)) } });
    const todos = deps.hideTodos
      ? Promise.resolve([])
      : getDatedTodos({ data: { from: dayKey(week), to: dayKey(addDays(week, 6)) } });
    const events: unknown = await getEvents({
      data: {
        from: addDays(week, -1).toISOString(),
        to: addDays(week, 8).toISOString(),
        ...(deps.members ? { memberIds: deps.members.split(",").map(Number) } : {}),
        ...(deps.deleted ? { deleted: true } : {}),
      },
    });
    return { session, events, meals: await meals, todos: await todos };
  },
  component: Home,
});

const providerMark = { local: "", google: "Google", apple: "iCloud" } as const;

function Home() {
  const data = Route.useLoaderData();
  const session = useSession(data.session);
  const events: ReadonlyArray<CalendarEvent> = useMemo(
    () => decode(EventsView, data.events),
    [data.events],
  );
  // The week's planned meals show beside its events, read-only; the plan is where they change (FR-39).
  const meals: ReadonlyArray<PlannedMeal> = useMemo(
    () => decode(MealsView, data.meals),
    [data.meals],
  );
  // Todos on their due or expire-by date, set apart from events (FR-43); never a private list's.
  const todos: ReadonlyArray<DatedTodo> = useMemo(
    () => decode(DatedTodosView, data.todos),
    [data.todos],
  );
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const [editing, setEditing] = useState<{ eventId?: number; day: string }>();

  // The root route sends anyone not signed in to /sign-in first.
  const member = session.member!;

  const week = search.week ? parseDay(search.week) : startOfWeek(new Date());
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const today = dayKey(new Date());
  const filter = search.members ? search.members.split(",").map(Number) : [];
  const memberOf = (id: number) => session.members.find((m) => m.id === id);
  const nameOf = (id: number) => memberOf(id)?.displayName ?? "?";

  const go = (to: Search) => navigate({ search: (prev) => ({ ...prev, ...to }) });
  const toggleFilter = (id: number) => {
    const next = filter.includes(id) ? filter.filter((m) => m !== id) : [...filter, id];
    void navigate({
      search: (prev) => {
        const { members: _, ...rest } = prev;
        return next.length > 0 ? { ...rest, members: next.join(",") } : rest;
      },
    });
  };

  const sorted = (day: Date) =>
    events
      .filter((event) => onDay(event, day))
      .sort((a, b) =>
        a.allDay !== b.allDay
          ? a.allDay
            ? -1
            : 1
          : a.start.epochMilliseconds - b.start.epochMilliseconds,
      );

  return (
    <div className="min-h-svh">
      <Header member={member} />
      <main className="grid gap-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => go({ week: dayKey(addDays(week, -7)) })}
          >
            ← Week
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => go({ week: dayKey(startOfWeek(new Date())) })}
          >
            This week
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => go({ week: dayKey(addDays(week, 7)) })}
          >
            Week →
          </Button>
          <h1 className="text-lg font-semibold">
            {week.toLocaleDateString(undefined, { month: "long", day: "numeric" })} –{" "}
            {addDays(week, 6).toLocaleDateString(undefined, {
              month: "long",
              day: "numeric",
              year: "numeric",
            })}
          </h1>
          <Button
            className="ml-auto"
            onClick={() =>
              setEditing({
                day: today >= dayKey(week) && today <= dayKey(days[6]!) ? today : dayKey(week),
              })
            }
          >
            New event
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm" aria-label="Show events for">
          <span className="text-muted-foreground">Showing:</span>
          <Button
            variant={filter.length === 0 ? "secondary" : "ghost"}
            size="xs"
            onClick={() => go({ members: undefined })}
          >
            Everyone
          </Button>
          {session.active.map((m) => (
            <Button
              key={m.id}
              variant={filter.includes(m.id) ? "secondary" : "ghost"}
              size="xs"
              onClick={() => toggleFilter(m.id)}
            >
              <MemberSwatch member={m} size={8} />
              {m.displayName}
            </Button>
          ))}
          <label className="ml-2 flex items-center gap-1">
            <input
              type="checkbox"
              checked={search.hideTodos !== true}
              onChange={(e) => go({ hideTodos: e.target.checked ? undefined : true })}
            />
            Show todos
          </label>
          <label className="ml-2 flex items-center gap-1">
            <input
              type="checkbox"
              checked={search.deleted === true}
              onChange={(e) => go({ deleted: e.target.checked ? true : undefined })}
            />
            Show deleted
          </label>
        </div>
        <div className="grid gap-2 md:grid-cols-7">
          {days.map((day) => {
            const key = dayKey(day);
            return (
              <section
                key={key}
                aria-label={key}
                className={`flex min-h-40 flex-col gap-1 rounded-lg border p-2 ${key === today ? "border-primary" : ""}`}
              >
                <button
                  type="button"
                  className="text-left text-sm font-medium"
                  onClick={() => setEditing({ day: key })}
                  title="Add an event this day"
                >
                  {day.toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}
                </button>
                {meals
                  .filter((meal) => meal.day === key)
                  .map((meal) => (
                    <Link
                      key={`meal-${meal.id}`}
                      to="/plan"
                      search={{ week: dayKey(week) }}
                      aria-label={`${meal.name ?? "Dinner"}: ${meal.dishes.map((dish) => dish.name).join(", ")}`}
                      className="rounded-md border border-dashed px-2 py-1 text-xs"
                    >
                      <span className="text-muted-foreground">🍽 {meal.name ?? "Dinner"}: </span>
                      {meal.dishes.map((dish) => dish.name).join(", ")}
                    </Link>
                  ))}
                {todos
                  // The member filter applies to todos too; up for grabs ones have no member (FR-44).
                  .filter(
                    (todo) =>
                      todo.date === key &&
                      (filter.length === 0 ||
                        (todo.holderId !== undefined && filter.includes(todo.holderId))),
                  )
                  .map((todo) => {
                    const holder =
                      todo.holderId === undefined ? undefined : memberOf(todo.holderId);
                    const finished = todo.state === "done" || todo.state === "missed";
                    return (
                      <Link
                        key={`todo-${todo.id}`}
                        to="/todos/$todoId"
                        params={{ todoId: String(todo.id) }}
                        aria-label={`Todo: ${todo.title}`}
                        style={edgeStyle(holder ? [holder.color] : [])}
                        className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${finished ? "text-muted-foreground line-through" : ""}`}
                      >
                        <span aria-hidden>{finished ? "☑" : "☐"}</span>
                        <span className="font-medium">{todo.title}</span>
                        <span className="ml-auto text-muted-foreground">
                          {todo.upForGrabs
                            ? "Up for grabs"
                            : todo.dateKind === "expires"
                              ? "expires"
                              : holder?.displayName}
                        </span>
                      </Link>
                    );
                  })}
                {sorted(day).map((event) => (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => setEditing({ eventId: event.id, day: key })}
                    style={edgeStyle(
                      event.members.flatMap((id) => {
                        const tagged = memberOf(id);
                        return tagged ? [tagged.color] : [];
                      }),
                    )}
                    className={`rounded-md px-2 py-1 text-left text-xs ${event.allDay ? "bg-primary/15" : "bg-muted"} ${event.deleted ? "line-through opacity-60" : ""}`}
                  >
                    <div className="font-medium">
                      {!event.allDay && (
                        <span className="text-muted-foreground">{timeLabel(event.start)} </span>
                      )}
                      {event.title}
                      {providerMark[event.provider] && (
                        <span className="ml-1 text-muted-foreground">
                          ({providerMark[event.provider]})
                        </span>
                      )}
                    </div>
                    <div className="text-muted-foreground">
                      {event.members.map(nameOf).join(", ")}
                    </div>
                  </button>
                ))}
              </section>
            );
          })}
        </div>
      </main>
      {editing && (
        <EventEditor
          key={`${editing.eventId ?? "new"}-${editing.day}`}
          {...(editing.eventId === undefined ? {} : { eventId: editing.eventId })}
          day={editing.day}
          me={member}
          members={session.members}
          active={session.active}
          onClose={() => setEditing(undefined)}
          onChanged={() => router.invalidate()}
        />
      )}
    </div>
  );
}
