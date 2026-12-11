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

/** Skippy: the screen on the wall, with arms. */
function Skippy() {
  return (
    <svg className="fn-skippy" viewBox="0 0 160 170" aria-label="Skippy">
      <g fill="none" stroke="#111" strokeWidth="7" strokeLinecap="round">
        <path d="M18 78Q-2 60 12 38M142 78q22 8 12 34" />
        <path d="M58 122v36H42M102 122v36h16" />
        <path d="M80 18V6" />
      </g>
      <circle cx="80" cy="7" r="7" fill="#ff3b30" stroke="#111" strokeWidth="4" />
      <rect
        x="16"
        y="18"
        width="128"
        height="104"
        rx="22"
        fill="#fff"
        stroke="#111"
        strokeWidth="7"
      />
      <rect x="30" y="32" width="100" height="74" rx="12" fill="#12c2e9" />
      <g fill="#111">
        <ellipse cx="62" cy="58" rx="8" ry="12" />
        <ellipse cx="98" cy="58" rx="8" ry="12" />
      </g>
      <g fill="#fff">
        <circle cx="65" cy="53" r="4" />
        <circle cx="101" cy="53" r="4" />
      </g>
      <path d="M56 78q24 30 48 0z" fill="#111" />
      <path d="M68 88q12-6 24 0-12 8-24 0z" fill="#ff3b30" />
      <circle cx="12" cy="36" r="9" fill="#fff" stroke="#111" strokeWidth="5" />
      <circle cx="153" cy="114" r="9" fill="#fff" stroke="#111" strokeWidth="5" />
    </svg>
  );
}

function Home() {
  const { toBuy } = useNews();
  return (
    <div className="fn-home">
      <Jump to="food" className="panel fn-lead">
        <span className="cap">Friday, {nowLabel}. Meanwhile, in the kitchen</span>
        <span className="bubble">{stories[0]!.head}, and B is cooking!</span>
        <Skippy />
        <Food day={0} />
      </Jump>
      <section className="panel fn-today">
        <Jump to="calendar" className="cap">
          Later that day →
        </Jump>
        <Events day={0} rest />
      </section>
      {people.map((p) => (
        <section key={p.id} className="panel fn-person" data-who={p.id}>
          <Jump to="todos" who={p.id} className="fn-name">
            {p.name}
          </Jump>
          <Todos who={p.id} />
        </section>
      ))}
      <section className="panel fn-groc">
        <Jump to="food" className="cap">
          {toBuy} to buy →
        </Jump>
        <Groceries />
      </section>
      <div className="fn-week strip">
        {days.slice(1).map((d, i) => (
          <Jump key={d.dow} to="calendar" day={i + 1} className="panel">
            <b>{d.short}</b>
            <span>{stories[i + 1]!.head}</span>
          </Jump>
        ))}
      </div>
    </div>
  );
}

function Funnies({ view }: { view: "wall" | "phone" }) {
  const { page } = useNews();
  return (
    <Shell view={view} theme="p-fn" nav={nav}>
      {page === "home" && <Home />}
      {page === "calendar" && <CalendarPage title="This week's episode" decor={<Skippy />} />}
      {page === "food" && <FoodPage title="What's cooking?" decor={<Skippy />} />}
      {page === "todos" && <TodosPage title="Meet the heroes" />}
    </Shell>
  );
}

export function FunniesWall() {
  return <Funnies view="wall" />;
}

export function FunniesPhone() {
  return <Funnies view="phone" />;
}
