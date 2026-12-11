import { CalendarDays, House, ListChecks, Utensils } from "lucide-react";
import { days, nowLabel, people } from "./data";
import { Food } from "./food";
import {
  CalendarPage,
  Events,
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
  home: { label: "Home", icon: <House /> },
  calendar: { label: "Calendar", icon: <CalendarDays /> },
  food: { label: "Food", icon: <Utensils /> },
  todos: { label: "To-dos", icon: <ListChecks /> },
};

function Home() {
  const { toBuy, left } = useNews();
  return (
    <div className="kp-home">
      <header className="kp-mast">
        <h1>The Daily Skippy</h1>
        <span>Friday, December 11</span>
        <strong>{nowLabel}</strong>
      </header>
      <Jump to="food" className="tile kp-lead">
        <span className="kick">Tonight</span>
        <span className="kp-head">{stories[0]!.head}</span>
        <span className="dek">{stories[0]!.dek}</span>
        <Food day={0} />
      </Jump>
      <section className="tile kp-today">
        <Jump to="calendar" className="tile-head">
          <h2>The rest of today</h2> <i>→</i>
        </Jump>
        <Events day={0} rest />
      </section>
      <section className="tile kp-todo">
        <Jump to="todos" className="tile-head">
          <h2>To-dos</h2> <span>{left()} left</span> <i>→</i>
        </Jump>
        <div className="kp-people">
          {people.map((p) => (
            <div key={p.id} data-who={p.id}>
              <Jump to="todos" who={p.id} className="kp-name">
                {p.name}
              </Jump>
              <Todos who={p.id} limit={2} />
            </div>
          ))}
        </div>
      </section>
      <section className="tile kp-groc">
        <Jump to="food" className="tile-head">
          <h2>Groceries</h2> <span>{toBuy} to buy</span> <i>→</i>
        </Jump>
        <Groceries />
      </section>
      <div className="kp-week strip">
        {days.slice(1).map((d, i) => (
          <Jump key={d.dow} to="calendar" day={i + 1} className="tile">
            <b>
              {d.short} {d.date}
            </b>
            <span>{stories[i + 1]!.head}</span>
            <em>{d.meal.name}</em>
          </Jump>
        ))}
      </div>
    </div>
  );
}

function Press({ view }: { view: "wall" | "phone" }) {
  const { page } = useNews();
  return (
    <Shell view={view} theme="p-kp" nav={nav}>
      {page === "home" && <Home />}
      {page === "calendar" && <CalendarPage title="The week" grid="people" />}
      {page === "food" && <FoodPage title="Food" />}
      {page === "todos" && <TodosPage title="To-dos" />}
    </Shell>
  );
}

export function PressWall() {
  return <Press view="wall" />;
}

export function PressPhone() {
  return <Press view="phone" />;
}
