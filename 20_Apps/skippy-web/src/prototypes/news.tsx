import { CalendarDays, House, ListChecks, Utensils } from "lucide-react";
import { type ReactNode, createContext, use, useMemo, useState, type CSSProperties } from "react";
import {
  type PersonId,
  clock,
  days,
  groceries,
  groceryItems,
  monthNotes,
  now,
  people,
  personById,
  todos,
  upcoming,
  whoLabel,
} from "./data";
import { Food } from "./food";
import { Who } from "./kit";

/* Shared parts for the interactive, newspaper-flavoured prototypes: where you are, what's ticked,
   and the Calendar, Food and To-do pages. Each prototype brings its own home page and its own look. */

export const pages = ["home", "calendar", "food", "todos"] as const;
export type Page = (typeof pages)[number];

/** Plain headline and summary for each of the seven days. */
export const stories = [
  {
    head: "Tacos at 6:30",
    loud: "Holy guacamole!",
    dek: "B mans the stove while Rose comes home from volleyball. Mya is due from the bakery at six. A movie follows.",
    needs: ["Avocados", "Limes", "Cilantro", "Shredded cheese", "Ground beef", "Taco shells"],
  },
  {
    head: "The tree comes home",
    loud: "Tree-mendous!",
    dek: "Rose plays a morning tournament, then all four pick out the tree at two. Nobody has to cook.",
    needs: [],
  },
  {
    head: "Pancakes at Grandma's",
    loud: "Flipping out!",
    dek: "Everyone is due at ten. Later, Dana reads Mya's essay and puts a chicken in the oven.",
    needs: ["Whole chicken"],
  },
  {
    head: "A quiet Monday",
    loud: "Ziti night live!",
    dek: "Jazz band at 7:15, yoga at six, and Mya bakes the ziti in between.",
    needs: ["Ziti", "Shredded cheese"],
  },
  {
    head: "Braces, then basketball",
    loud: "Brace yourself!",
    dek: "Dana takes Rose to the orthodontist at four. B plays at seven, after soup.",
    needs: [],
  },
  {
    head: "Rose takes the stage",
    loud: "Encore! Encore!",
    dek: "The winter concert starts at 6:30 and everyone is going. Grilled cheese first.",
    needs: ["Shredded cheese"],
  },
  {
    head: "Help for the furnace",
    loud: "Stir crazy!",
    dek: "The furnace gets its service at nine. B makes stir-fry before Dana's book club.",
    needs: ["Broccoli"],
  },
];

interface News {
  page: Page;
  day: number;
  who: PersonId | null;
  go: (page: Page, to?: { day?: number; who?: PersonId }) => void;
  setDay: (day: number) => void;
  isDone: (id: string) => boolean;
  toggle: (id: string) => void;
  toBuy: number;
  left: (who?: PersonId) => number;
}

const NewsContext = createContext<News | null>(null);

const todoId = (who: PersonId, text: string) => `todo/${who}/${text}`;
const foodId = (name: string) => `food/${name}`;

const startDone = new Set([
  ...people.flatMap((p) => todos[p.id].filter((t) => t.done).map((t) => todoId(p.id, t.text))),
  ...groceryItems.filter((i) => i.got).map((i) => foodId(i.name)),
]);

/** Holds what is ticked and selected. In memory only: a reload puts everything back. */
export function NewsProvider({
  page = "home",
  onPage,
  children,
}: {
  page?: Page;
  onPage?: (page: Page) => void;
  children: ReactNode;
}) {
  const [day, setDay] = useState(0);
  const [who, setWho] = useState<PersonId | null>(null);
  const [done, setDone] = useState<ReadonlySet<string>>(startDone);

  const value = useMemo<News>(() => {
    const left = (p?: PersonId) =>
      people
        .filter((x) => !p || x.id === p)
        .flatMap((x) => todos[x.id].filter((t) => !done.has(todoId(x.id, t.text)))).length;
    return {
      page,
      day,
      who,
      setDay,
      left,
      toBuy: groceryItems.filter((i) => !done.has(foodId(i.name))).length,
      isDone: (id) => done.has(id),
      toggle: (id) =>
        setDone((prev) => {
          const next = new Set(prev);
          if (!next.delete(id)) next.add(id);
          return next;
        }),
      go: (to, options) => {
        setDay(options?.day ?? 0);
        setWho(options?.who ?? null);
        onPage?.(to);
      },
    };
  }, [page, onPage, day, who, done]);

  return <NewsContext value={value}>{children}</NewsContext>;
}

export function useNews(): News {
  const news = use(NewsContext);
  if (!news) throw new Error("useNews needs a NewsProvider");
  return news;
}

function Tick({ id, children, trailing }: { id: string; children: ReactNode; trailing?: string }) {
  const { isDone, toggle } = useNews();
  return (
    <label className="ck">
      <input type="checkbox" checked={isDone(id)} onChange={() => toggle(id)} />
      <span className="ck-box" aria-hidden="true" />
      <span className="ck-text">{children}</span>
      {trailing ? <span className="ck-trail">{trailing}</span> : null}
    </label>
  );
}

export function Todos({ who, limit }: { who: PersonId; limit?: number }) {
  return (
    <div className="ck-list">
      {todos[who].slice(0, limit).map((t) => (
        <Tick key={t.text} id={todoId(who, t.text)}>
          {t.text}
        </Tick>
      ))}
    </div>
  );
}

export function Groceries({ names, limit }: { names?: string[]; limit?: number }) {
  return (
    <div className="ck-list">
      {groceryItems
        .filter((i) => !names || names.includes(i.name))
        .slice(0, limit)
        .map((i) => (
          <Tick key={i.name} id={foodId(i.name)} trailing={i.qty}>
            {i.name}
          </Tick>
        ))}
    </div>
  );
}

function Aisles() {
  return groceries.map((g) => (
    <section key={g.aisle} className="aisle">
      <h3>{g.aisle}</h3>
      <Groceries names={g.items.map((i) => i.name)} />
    </section>
  ));
}

/** A link in the newspaper sense: "continued on the next page". */
export function Jump({
  to,
  day,
  who,
  className = "jump",
  children,
}: {
  to: Page;
  day?: number;
  who?: PersonId;
  className?: string;
  children: ReactNode;
}) {
  const { go } = useNews();
  return (
    <button type="button" className={className} onClick={() => go(to, { day, who })}>
      {children}
    </button>
  );
}

export function Events({ day, rest }: { day: number; rest?: boolean }) {
  return (
    <ul className="events">
      {(rest ? upcoming : days[day]!.events).map((e) => (
        <li key={e.title} data-past={day === 0 && e.end < now}>
          <time>{clock(e.start)}</time>
          <b>{e.title}</b>
          <Who ids={e.who} />
        </li>
      ))}
    </ul>
  );
}

const cookLine = (day: number) => {
  const cook = days[day]!.meal.cook;
  return cook ? `${personById[cook].name} cooks` : "Nobody cooks";
};

export interface NavItem {
  label: string;
  icon: ReactNode;
}

export function Shell({
  view,
  theme,
  nav,
  brand,
  children,
}: {
  view: "wall" | "phone";
  theme: string;
  nav: Record<Page, NavItem>;
  brand?: ReactNode;
  children: ReactNode;
}) {
  const { page, who, go, toBuy, left } = useNews();
  const counts: Record<Page, string> = {
    home: "",
    calendar: `${upcoming.length} today`,
    food: `${toBuy} to buy`,
    todos: `${left()} to do`,
  };
  return (
    <div className={`proto p-nw ${theme}`} data-view={view} data-page={page}>
      <nav className="nw-nav" aria-label="Sections">
        {brand}
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            data-page={p}
            data-on={page === p}
            aria-current={page === p ? "page" : undefined}
            onClick={() => go(p)}
          >
            <span className="nw-icon">{nav[p].icon}</span>
            <span className="nw-label">{nav[p].label}</span>
            <span className="nw-count">{counts[p]}</span>
          </button>
        ))}
      </nav>
      <main className="nw-main" key={`${page}${who ?? ""}`}>
        {children}
      </main>
    </div>
  );
}

export function Month() {
  const { day, setDay } = useNews();
  return (
    <section className="month" aria-label="December">
      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
        <b key={d}>{d}</b>
      ))}
      {Array.from({ length: 35 }, (_, i) => {
        const n = i - 1;
        const note = n > 0 ? monthNotes[n] : undefined;
        const inner = (
          <>
            {n > 0 && n < 32 ? n : null}
            {note ? (
              <i data-who={note.who.length === 1 ? note.who[0] : undefined}>{note.title}</i>
            ) : null}
          </>
        );
        return n >= 11 && n <= 17 ? (
          <button key={i} type="button" data-on={day === n - 11} onClick={() => setDay(n - 11)}>
            {inner}
          </button>
        ) : (
          <div key={i} data-past={n < 11}>
            {inner}
          </div>
        );
      })}
    </section>
  );
}

function PeopleWeek() {
  const { day, setDay, go } = useNews();
  return (
    <section className="pweek">
      <span />
      {days.map((d, i) => (
        <button key={d.dow} type="button" data-on={day === i} onClick={() => setDay(i)}>
          {i === 0 ? "Today" : d.short} <b>{d.date}</b>
        </button>
      ))}
      {people.map((p) => [
        <button
          key={p.id}
          type="button"
          className="pweek-who"
          data-who={p.id}
          onClick={() => go("todos", { who: p.id })}
        >
          {p.name}
        </button>,
        ...days.map((d, i) => (
          <div key={p.id + d.dow} data-who={p.id} data-on={day === i}>
            {d.events
              .filter((e) => e.who.length < 4 && e.who.includes(p.id) && (i > 0 || e.end > now))
              .map((e) => (
                <span key={e.title}>{e.title}</span>
              ))}
          </div>
        )),
      ])}
      <span className="pweek-all">All</span>
      {days.map((d, i) => (
        <div key={d.dow} className="pweek-shared" data-on={day === i}>
          {d.events
            .filter((e) => e.who.length === 4)
            .map((e) => (
              <span key={e.title}>{e.title}</span>
            ))}
        </div>
      ))}
    </section>
  );
}

export interface PageText {
  title: string;
  heads?: string[];
  decor?: ReactNode;
}

export function CalendarPage({
  title,
  heads,
  decor,
  grid = "month",
  dayArt,
  hero,
}: PageText & { grid?: "month" | "people" | "none"; dayArt?: DayArt; hero?: ReactNode }) {
  const { day, setDay } = useNews();
  const d = days[day]!;
  return (
    <div className="pg pg-cal">
      <header className="pg-head">
        <h1>{title}</h1>
        <span>December 2026</span>
      </header>
      {hero}
      <div className="strip cal-days">
        {days.map((x, i) => (
          <button key={x.dow} type="button" data-on={i === day} onClick={() => setDay(i)}>
            {dayArt?.(i)}
            <b>
              {i === 0 ? "Today" : x.short} {x.date}
            </b>
            <span>{heads?.[i] ?? stories[i]!.head}</span>
          </button>
        ))}
      </div>
      <section className="lead cal-lead">
        {decor}
        <p className="kick">
          {d.dow}, December {d.date}
        </p>
        <h2>{heads?.[day] ?? stories[day]!.head}</h2>
        <p className="dek">{stories[day]!.dek}</p>
        <Events day={day} />
        <Jump to="food" day={day} className="jump dinner">
          <span>Dinner: {d.meal.name} →</span>
          <Food day={day} />
        </Jump>
      </section>
      {grid === "month" ? <Month /> : null}
      {grid === "people" ? <PeopleWeek /> : null}
    </div>
  );
}

export function FoodPage({
  title,
  decor,
  listTitle = "Groceries",
  dayArt = (i) => <Food day={i} />,
}: PageText & { listTitle?: string; dayArt?: DayArt }) {
  const { day, setDay, toBuy } = useNews();
  const d = days[day]!;
  const needs = stories[day]!.needs;
  return (
    <div className="pg pg-food">
      <header className="pg-head">
        <h1>{title}</h1>
        <span>Seven dinners, {toBuy} things to buy</span>
      </header>
      <div className="strip food-days">
        {days.map((x, i) => (
          <button key={x.dow} type="button" data-on={i === day} onClick={() => setDay(i)}>
            {dayArt(i)}
            <b>{i === 0 ? "Tonight" : x.short}</b>
            <span>{x.meal.name}</span>
          </button>
        ))}
      </div>
      <section className="lead food-lead">
        {decor}
        <Food day={day} />
        <div className="food-text">
          <p className="kick">
            {day === 0 ? "Tonight" : d.dow}. {cookLine(day)}.
          </p>
          <h2>{d.meal.name}</h2>
          <p className="dek">{d.meal.note}.</p>
          {needs.length > 0 ? (
            <div className="needs">
              <h3>What it needs</h3>
              <Groceries names={needs} />
            </div>
          ) : (
            <p className="needs-none">Nothing to buy for this one.</p>
          )}
        </div>
      </section>
      <section className="food-list">
        <h2>{listTitle}</h2>
        <div className="aisles">
          <Aisles />
        </div>
      </section>
    </div>
  );
}

const nextFor = (who: PersonId) =>
  days.flatMap((d, i) =>
    d.events
      .filter((e) => e.who.includes(who) && (i > 0 || e.end > now))
      .map((e) => ({ ...e, i, when: `${i === 0 ? "Today" : d.short} ${clock(e.start)}` })),
  );

const leftLine = (n: number) =>
  n === 0 ? "All done" : `${n} thing${n === 1 ? "" : "s"} left to do`;

export function TodosPage({ title, poster }: PageText & { poster?: (who: PersonId) => ReactNode }) {
  const { who, go, left } = useNews();
  if (who) {
    const cooks = days.filter((d) => d.meal.cook === who);
    return (
      <div className="pg pg-one" data-who={who}>
        <section className="one-main">
          <button type="button" className="jump" onClick={() => go("todos")}>
            ← Everyone
          </button>
          {poster?.(who)}
          <h1>{personById[who].name}</h1>
          <p className="dek">{leftLine(left(who))}</p>
          <Todos who={who} />
        </section>
        <section className="one-side">
          <h2>Coming up</h2>
          <ul>
            {nextFor(who)
              .slice(0, 7)
              .map((e) => (
                <li key={e.when}>
                  <Jump to="calendar" day={e.i} className="line">
                    <time>{e.when}</time>
                    <b>{e.title}</b>
                    <span>{e.who.length === 1 ? "" : whoLabel(e.who)}</span>
                  </Jump>
                </li>
              ))}
          </ul>
          <h2>Cooking</h2>
          <ul>
            {cooks.map((d) => (
              <li key={d.dow}>
                <Jump to="food" day={days.indexOf(d)} className="line">
                  <time>{d.short}</time>
                  <b>{d.meal.name}</b>
                </Jump>
              </li>
            ))}
          </ul>
        </section>
      </div>
    );
  }
  return (
    <div className="pg pg-todos">
      <header className="pg-head">
        <h1>{title}</h1>
        <span>{leftLine(left())}</span>
      </header>
      <div className="td-grid">
        {people.map((p) => (
          <section key={p.id} className="td" data-who={p.id}>
            {poster?.(p.id)}
            <Jump to="todos" who={p.id} className="td-name">
              {p.name}
            </Jump>
            <Todos who={p.id} />
            <ul className="td-list">
              {nextFor(p.id)
                .slice(0, 5)
                .map((e) => (
                  <li key={e.when}>
                    <Jump to="calendar" day={e.i} className="td-ev">
                      <time>{e.when}</time>
                      <b>{e.title}</b>
                    </Jump>
                  </li>
                ))}
            </ul>
            <p className="td-next">
              Next: {nextFor(p.id)[0]!.title}, {nextFor(p.id)[0]!.when.toLowerCase()}
            </p>
            <Jump to="todos" who={p.id}>
              {p.name}'s week →
            </Jump>
          </section>
        ))}
      </div>
    </div>
  );
}

/* ---- Extras for the round-three concepts ---- */

type DayArt = (day: number) => ReactNode;

/** Hours of plans in a day. For today, only what's still to come. */
export const hoursOn = (day: number) =>
  (day === 0 ? upcoming : days[day]!.events).reduce((sum, e) => sum + e.end - e.start, 0);

/** How many of someone's three to-dos are done. */
export function useDone() {
  const { left } = useNews();
  return (who: PersonId) => todos[who].length - left(who);
}

/** A titled section whose heading opens the full page. */
export function Block({
  to,
  title,
  note,
  className = "",
  children,
}: {
  to: Page;
  title: string;
  note?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`blk ${className}`}>
      <Jump to={to} className="blk-head">
        <h2>{title}</h2>
        <span>{note ?? "→"}</span>
      </Jump>
      {children}
    </section>
  );
}

const icons = {
  home: <House />,
  calendar: <CalendarDays />,
  food: <Utensils />,
  todos: <ListChecks />,
};

export type View = "wall" | "phone";

/** Frame for a concept: section buttons plus whichever page is open. */
export function Concept({
  view,
  theme,
  labels = ["Home", "Calendar", "Food", "To-dos"],
  brand,
  ...content
}: {
  view: View;
  theme: string;
  labels?: [string, string, string, string];
  brand?: ReactNode;
} & Record<Page, ReactNode>) {
  const { page } = useNews();
  const nav = Object.fromEntries(
    pages.map((p, i) => [p, { label: labels[i]!, icon: icons[p] }]),
  ) as Record<Page, NavItem>;
  return (
    <Shell view={view} theme={`p-r3 ${theme}`} nav={nav} brand={brand}>
      {content[page]}
    </Shell>
  );
}

/** The week on one clock, 7 AM to 10 PM. Themes lay it out as rows or columns. */
export function Week() {
  const { day, setDay } = useNews();
  return (
    <section className="wk hero" aria-label="This week">
      {days.map((d, i) => (
        <button key={d.dow} type="button" data-on={i === day} onClick={() => setDay(i)}>
          <b>
            {i === 0 ? "Today" : d.short} {d.date}
          </b>
          <span className="wk-track">
            {(i === 0 ? upcoming : d.events).map((e, k, all) => (
              <span
                key={e.title}
                className="wk-ev"
                data-who={e.who.length < 4 ? e.who[0] : "all"}
                style={
                  {
                    "--s": (e.start - 7) / 15,
                    "--l": (e.end - e.start) / 15,
                    "--room": ((all[k + 1]?.start ?? 22) - e.start) / 15,
                  } as CSSProperties
                }
              >
                <i />
                <em>{e.title}</em>
              </span>
            ))}
          </span>
        </button>
      ))}
    </section>
  );
}
