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
  home: { label: "Front page", icon: "A" },
  calendar: { label: "Calendar", icon: "B" },
  food: { label: "Kitchen", icon: "C" },
  todos: { label: "Assignments", icon: "D" },
};

function Home() {
  const { toBuy } = useNews();
  return (
    <div className="dy-home">
      <header className="dy-mast">
        <span>Friday, December 11, 2026</span>
        <h1>The Daily Skippy</h1>
        <span>Afternoon edition, {nowLabel}</span>
      </header>
      <section className="dy-today">
        <h2>The rest of today</h2>
        <Events day={0} rest />
        <Jump to="calendar">Continued on page B</Jump>
      </section>
      <article className="dy-lead">
        <Jump to="food" className="dy-story">
          <span className="dy-head">{stories[0]!.head}</span>
          <span className="dek">{stories[0]!.dek}</span>
          <Food day={0} />
        </Jump>
      </article>
      <section className="dy-market">
        <h2>Market report</h2>
        <Groceries limit={7} />
        <Jump to="food">All {toBuy} on page C</Jump>
      </section>
      <div className="dy-jobs">
        {people.map((p) => (
          <section key={p.id}>
            <Jump to="todos" who={p.id} className="dy-name">
              {p.name}
            </Jump>
            <Todos who={p.id} />
          </section>
        ))}
      </div>
      <div className="dy-week strip">
        {days.slice(1).map((d, i) => (
          <Jump key={d.dow} to="calendar" day={i + 1} className="dy-day">
            <b>{d.dow}</b>
            <span>{stories[i + 1]!.head}</span>
            <span>{d.meal.name}</span>
          </Jump>
        ))}
      </div>
    </div>
  );
}

function Daily({ view }: { view: "wall" | "phone" }) {
  const { page } = useNews();
  return (
    <Shell view={view} theme="p-dy" nav={nav}>
      {page === "home" && <Home />}
      {page === "calendar" && <CalendarPage title="The calendar" />}
      {page === "food" && <FoodPage title="The kitchen" listTitle="Market report" />}
      {page === "todos" && <TodosPage title="Assignments" />}
    </Shell>
  );
}

export function DailyWall() {
  return <Daily view="wall" />;
}

export function DailyPhone() {
  return <Daily view="phone" />;
}
