import { CalendarDays, ListChecks, Newspaper, Utensils } from "lucide-react";
import { ampm, nowLabel, people, personById, upcoming } from "./data";
import { Food } from "./food";
import {
  CalendarPage,
  FoodPage,
  Groceries,
  Jump,
  Shell,
  Todos,
  TodosPage,
  stories,
  useNews,
} from "./news";

const nav = {
  home: { label: "Cover", icon: <Newspaper /> },
  calendar: { label: "What's on", icon: <CalendarDays /> },
  food: { label: "Grub", icon: <Utensils /> },
  todos: { label: "Wanted", icon: <ListChecks /> },
};

function Burst() {
  const points = Array.from({ length: 36 }, (_, i) => {
    const r = i % 2 ? 80 : 98;
    const a = (i * Math.PI) / 18;
    return `${(100 + r * Math.cos(a)).toFixed(1)},${(100 + r * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
  return (
    <svg className="ex-burst" viewBox="0 0 200 200" aria-hidden="true">
      <polygon points={points} fill="#ffe100" stroke="#111" strokeWidth="4" />
      <text x="100" y="90" textAnchor="middle" fontSize="30">
        Tacos at
      </text>
      <text x="100" y="140" textAnchor="middle" fontSize="54">
        6:30
      </text>
    </svg>
  );
}

function Home() {
  const { toBuy, left } = useNews();
  return (
    <div className="ex-home">
      <header className="ex-mast">
        <h1>Skippy Extra!</h1>
        <span>Friday, December 11</span>
        <strong>{nowLabel}</strong>
      </header>
      <Jump to="food" className="ex-cover">
        <span className="ex-head">{stories[0]!.loud}</span>
        <Food day={0} />
        <Burst />
        <span className="ex-cap">B mans the stove. Movie to follow.</span>
      </Jump>
      <section className="ex-tease ex-wanted">
        <Jump to="todos" className="ex-th">
          {left()} chores still at large
        </Jump>
        {people.map((p) => (
          <div key={p.id} data-who={p.id}>
            <Jump to="todos" who={p.id} className="ex-name">
              {p.name}
            </Jump>
            <Todos who={p.id} limit={2} />
          </div>
        ))}
      </section>
      <section className="ex-tease ex-missing">
        <Jump to="food" className="ex-th">
          Missing: {toBuy} groceries
        </Jump>
        <Groceries limit={6} />
      </section>
      <Jump to="calendar" className="ex-ticker">
        {upcoming.slice(1).map((e) => (
          <span key={e.title}>
            <b>{ampm(e.start)}</b> {e.title}
          </span>
        ))}
      </Jump>
    </div>
  );
}

const heads = stories.map((s) => s.loud);

function Extra({ view }: { view: "wall" | "phone" }) {
  const { page } = useNews();
  return (
    <Shell view={view} theme="p-ex" nav={nav}>
      {page === "home" && <Home />}
      {page === "calendar" && <CalendarPage title="What's on" heads={heads} />}
      {page === "food" && <FoodPage title="Grub" listTitle="Missing groceries" />}
      {page === "todos" && (
        <TodosPage
          title="Wanted!"
          poster={(who) => (
            <span className="ex-mug" aria-hidden="true">
              {personById[who].initial}
            </span>
          )}
        />
      )}
    </Shell>
  );
}

export function ExtraWall() {
  return <Extra view="wall" />;
}

export function ExtraPhone() {
  return <Extra view="phone" />;
}
