import { clock, nowLabel, people, type PersonId, personById, upcoming } from "./data";
import {
  Block,
  CalendarPage,
  Concept,
  FoodPage,
  Groceries,
  Jump,
  Todos,
  TodosPage,
  Week,
  type View,
  stories,
  useDone,
  useNews,
} from "./news";

function Fish({ who, flip }: { who: PersonId; flip?: boolean }) {
  const done = useDone()(who) === 3;
  return (
    <svg
      className="de-fish swim"
      viewBox="0 0 120 80"
      data-who={who}
      aria-label={personById[who].name}
      style={{ animationDelay: `${-people.findIndex((p) => p.id === who) * 2.2}s` }}
    >
      <g transform={flip ? "translate(120) scale(-1 1)" : undefined}>
        <path d="M26 42L2 16q-2 26 0 52z" fill="var(--me)" />
        <path d="M50 18q18-18 38 2z" fill="var(--me)" />
        <ellipse cx="66" cy="42" rx="46" ry="28" fill="var(--me)" />
        <path d="M22 46q40 32 86 4-12 20-42 20-32 0-44-24z" fill="#fff" opacity=".28" />
        <circle cx="92" cy="34" r="9" fill="#fff" />
        <circle cx="94" cy="35" r="5" fill="#06202e" />
        <path
          d="M96 52q6 2 11-3"
          fill="none"
          stroke="#06202e"
          strokeWidth="3"
          strokeLinecap="round"
        />
        {done ? <path d="M62 14l-4-18 10 8 8-10 6 11 10-6-4 17z" fill="#ffd84d" /> : null}
      </g>
      <text x={flip ? 64 : 58} y="52" textAnchor="middle" fontSize="28" fill="#fff">
        {personById[who].initial}
      </text>
    </svg>
  );
}

const depth = (h: number) => ((h - 15) / 6) * 100;

function Water() {
  return (
    <div className="de-water">
      <svg className="de-waves" viewBox="0 0 800 40" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 22q50-22 100 0t100 0 100 0 100 0 100 0 100 0 100 0 100 0V0H0z" fill="#eafcff" />
      </svg>
      <p className="de-now">{nowLabel}, at the surface</p>
      {upcoming.map((e, i) => (
        <div
          key={e.title}
          className="de-event"
          style={{ "--depth": depth(e.start), "--x": [4, 46, 10, 34, 2][i] } as React.CSSProperties}
        >
          <Jump to="calendar" className={e.who.length === 4 ? "de-bubble de-big" : "de-bubble"}>
            <b>{e.title}</b>
            <span>{clock(e.start)}</span>
          </Jump>
          <div className="de-school">
            {e.who.map((w, k) => (
              <Fish key={w} who={w} flip={k % 2 === 1} />
            ))}
          </div>
        </div>
      ))}
      <svg className="de-floor" viewBox="0 0 800 120" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 70q120-40 260-10t280-10 260 0v70H0z" fill="#e8c98a" />
        <g fill="none" strokeLinecap="round" strokeWidth="9">
          <path d="M60 100q-18-30 4-50t-2-44M90 100q16-24 0-44" stroke="#1fae7a" />
          <path d="M700 90q0-30-20-44m20 24q4-30 24-40m-24 60q24-10 40-30" stroke="#ff6f7d" />
        </g>
      </svg>
    </div>
  );
}

function Home() {
  const { toBuy, left } = useNews();
  return (
    <div className="home">
      <Water />
      <Jump to="food" className="de-dinner">
        <span>Tonight's catch</span>
        <b>{stories[0]!.head}</b>
      </Jump>
      <Block to="todos" title="To-dos" note={`${left()} left →`} className="de-todos">
        {people.map((p) => (
          <div key={p.id} data-who={p.id} className="de-row">
            <Jump to="todos" who={p.id} className="de-name">
              {p.name}
            </Jump>
            <Todos who={p.id} limit={2} />
          </div>
        ))}
      </Block>
      <Block to="food" title="Treasure" note={`${toBuy} to find →`} className="de-chest">
        <Groceries limit={5} />
      </Block>
    </div>
  );
}

export function Deepend({ view }: { view: View }) {
  return (
    <Concept
      view={view}
      theme="p-de"
      labels={["Reef", "Tides", "Galley", "School"]}
      home={<Home />}
      calendar={<CalendarPage title="Tides" grid="none" hero={<Week />} />}
      food={<FoodPage title="The galley" listTitle="Treasure to find" />}
      todos={<TodosPage title="The school" poster={(who) => <Fish who={who} />} />}
    />
  );
}
