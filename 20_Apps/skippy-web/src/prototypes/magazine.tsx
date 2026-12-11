import { CalendarDays, House, ListChecks, Utensils } from "lucide-react";
import { clock, days, nowLabel, people, upcoming } from "./data";
import { Food } from "./food";
import { CalendarPage, FoodPage, Jump, Shell, TodosPage, stories, useNews } from "./news";

const nav = {
  home: { label: "Cover", icon: <House /> },
  calendar: { label: "Calendar", icon: <CalendarDays /> },
  food: { label: "Food", icon: <Utensils /> },
  todos: { label: "To-dos", icon: <ListChecks /> },
};

function Home() {
  const { toBuy, left } = useNews();
  return (
    <div className="mg-home">
      <h1>Skippy</h1>
      <p className="mg-date">
        Friday, December 11 <b>{nowLabel}</b>
      </p>
      <Jump to="food" className="mg-hero">
        <Food day={0} />
      </Jump>
      <div className="mg-left">
        <Jump to="food" className="mg-line mg-big">
          <b>{stories[0]!.head}</b>
          <span>B cooks. Beef, beans, all the toppings.</span>
        </Jump>
        <Jump to="calendar" className="mg-line">
          <b>Still to come</b>
          {upcoming.slice(1).map((e) => (
            <span key={e.title}>
              <time>{clock(e.start)}</time> {e.title}
            </span>
          ))}
        </Jump>
      </div>
      <div className="mg-right">
        <div className="mg-line">
          <Jump to="todos" className="mg-th">
            {left()} things to do
          </Jump>
          {people.map((p) => (
            <Jump key={p.id} to="todos" who={p.id} className="mg-who">
              <em>{p.name}</em>
              <i>{left(p.id) === 0 ? "Done!" : left(p.id)}</i>
            </Jump>
          ))}
        </div>
        <Jump to="food" className="mg-line">
          <b>{toBuy} to buy</b>
          <span>Limes, cilantro, taco shells and the rest</span>
        </Jump>
      </div>
      <div className="mg-week strip">
        {days.slice(1).map((d, i) => (
          <Jump key={d.dow} to="calendar" day={i + 1} className="mg-day">
            <b>{d.short}</b>
            <span>{stories[i + 1]!.head}</span>
          </Jump>
        ))}
      </div>
    </div>
  );
}

function Magazine({ view }: { view: "wall" | "phone" }) {
  const { page } = useNews();
  return (
    <Shell view={view} theme="p-mg" nav={nav}>
      {page === "home" && <Home />}
      {page === "calendar" && <CalendarPage title="December" />}
      {page === "food" && <FoodPage title="Food" listTitle="Shopping" />}
      {page === "todos" && <TodosPage title="To-dos" />}
    </Shell>
  );
}

export function MagazineWall() {
  return <Magazine view="wall" />;
}

export function MagazinePhone() {
  return <Magazine view="phone" />;
}
