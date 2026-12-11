import { days, nowLabel, people, type PersonId, personById } from "./data";
import { Food } from "./food";
import {
  Block,
  CalendarPage,
  Concept,
  Events,
  FoodPage,
  Groceries,
  Jump,
  Todos,
  TodosPage,
  type View,
  hoursOn,
  stories,
  useDone,
  useNews,
} from "./news";

const heads = [
  [60, 40],
  [26, 78],
  [94, 92],
] as const;

/** Three buds, one per to-do. Each opens when its turn comes. */
function Plant({ who }: { who: PersonId }) {
  const done = useDone()(who);
  return (
    <svg
      className="gd-plant"
      viewBox="0 0 120 200"
      data-who={who}
      aria-label={`${done} of 3 in bloom`}
    >
      <g className="sway" style={{ transformOrigin: "50% 100%" }}>
        <g fill="none" stroke="#3c8d3f" strokeWidth="6" strokeLinecap="round">
          <path d="M60 150V44M60 124Q30 116 27 84M60 136Q92 128 94 98" />
        </g>
        <path d="M60 128q-34 2-44-18 30-8 44 18zM60 142q32 4 46-14-28-10-46 14z" fill="#57b457" />
        {heads.map(([cx, cy], i) =>
          i < done ? (
            <g key={i}>
              {Array.from({ length: 8 }, (_, k) => (
                <ellipse
                  key={k}
                  cx={cx}
                  cy={cy - 15}
                  rx="8"
                  ry="13"
                  fill="var(--me)"
                  transform={`rotate(${k * 45} ${cx} ${cy})`}
                />
              ))}
              <circle cx={cx} cy={cy} r="9" fill="#ffd84d" />
            </g>
          ) : (
            <g key={i}>
              <path d={`M${cx - 10} ${cy + 6}q-2-20 10-26 12 6 10 26-10 8-20 0z`} fill="#57b457" />
              <path d={`M${cx - 4} ${cy - 10}q4-10 8 0l-1 8h-6z`} fill="var(--me)" />
            </g>
          ),
        )}
      </g>
      <path d="M22 146h76l-9 50q-1 4-5 4H36q-4 0-5-4z" fill="#c9643b" />
      <path d="M16 140h88v16H16z" fill="#dd7a4e" />
      <text x="60" y="184" textAnchor="middle" fontSize="20" fill="#fff">
        {personById[who].name}
      </text>
    </svg>
  );
}

/** Taller sprouts for longer days. */
function Sprout({ day }: { day: number }) {
  const h = 8 + hoursOn(day) * 4.5;
  return (
    <svg className="gd-sprout" viewBox="0 0 100 64" aria-hidden="true">
      <path d={`M50 64V${60 - h}`} stroke="#3c8d3f" strokeWidth="5" strokeLinecap="round" />
      <path
        d={`M50 ${62 - h}q-24 2-28-16 22-4 28 16zM50 ${62 - h}q24 2 28-16-22-4-28 16z`}
        fill="#57b457"
      />
    </svg>
  );
}

function Home() {
  const { toBuy, left } = useNews();
  return (
    <div className="home">
      <svg
        className="gd-sky"
        viewBox="0 0 1100 420"
        preserveAspectRatio="xMidYMax slice"
        aria-hidden="true"
      >
        <circle cx="230" cy="112" r="62" fill="#ffd84d" />
        <g fill="#fff">
          <path d="M330 96q0-28 30-28 10-26 40-20 30 4 32 30 28 0 28 24 0 18-22 18H352q-22 0-22-24zM640 70q0-20 22-20 8-18 28-14 22 2 24 22 20 0 20 16 0 14-16 14h-62q-16 0-16-18z" />
        </g>
        <path d="M0 330q260-110 560-30t540-50v170H0z" fill="#8ed081" />
        <path d="M0 380q300-70 600-20t500-30v90H0z" fill="#6bbf63" />
      </svg>
      <header className="gd-head">
        <h1>{nowLabel}</h1>
        <p>Friday in the garden. {12 - left()} of 12 in bloom.</p>
      </header>
      <div className="gd-bed">
        {people.map((p) => (
          <div key={p.id} data-who={p.id}>
            <Jump to="todos" who={p.id} className="gd-pot">
              <Plant who={p.id} />
            </Jump>
            <div className="gd-soil">
              <Todos who={p.id} />
            </div>
          </div>
        ))}
      </div>
      <Block to="calendar" title="Today" className="gd-today">
        <Events day={0} rest />
      </Block>
      <Block to="food" title="Harvest list" note={`${toBuy} to pick →`} className="gd-crate">
        <Groceries limit={5} />
      </Block>
      <Jump to="food" className="gd-dinner">
        <Food day={0} />
        <span>
          <b>{stories[0]!.head}</b>
          {days[0]!.meal.note}
        </span>
      </Jump>
    </div>
  );
}

export function Garden({ view }: { view: View }) {
  return (
    <Concept
      view={view}
      theme="p-gd"
      labels={["Garden", "Seasons", "Harvest", "Plots"]}
      home={<Home />}
      calendar={
        <CalendarPage grid="none" title="What's coming up" dayArt={(i) => <Sprout day={i} />} />
      }
      food={<FoodPage title="Harvest" listTitle="To pick" />}
      todos={<TodosPage title="Our plots" poster={(who) => <Plant who={who} />} />}
    />
  );
}
