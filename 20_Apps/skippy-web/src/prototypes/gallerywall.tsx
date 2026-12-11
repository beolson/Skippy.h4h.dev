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
  TodosPage,
  type View,
  stories,
  useDone,
  useNews,
} from "./news";

const paint: Record<PersonId, string> = {
  dana: "#d9592c",
  b: "#24539c",
  rose: "#d4507f",
  mya: "#e3ae2b",
};

/** An abstract of the day: one stripe per plan, as tall as it is long, in the colors of who's going. */
function Abstract({ day }: { day: number }) {
  const events = days[day]!.events;
  const total = events.reduce((s, e) => s + e.end - e.start, 0);
  let top = 0;
  return (
    <svg className="gw-art" viewBox="0 0 140 100" preserveAspectRatio="none" aria-hidden="true">
      <rect width="140" height="100" fill="#f1e8d5" />
      {events.map((e, i) => {
        const h = ((e.end - e.start) / total) * 100;
        const inset = i % 2 ? 22 : 0;
        const w = (140 - inset - (i % 3 ? 0 : 26)) / e.who.length;
        const y = top;
        top += h;
        return e.who.map((who, k) => (
          <rect
            key={`${e.title}${who}`}
            x={inset + k * w}
            y={y + 1.5}
            width={w - 1.5}
            height={h - 3}
            fill={paint[who]}
          />
        ));
      })}
    </svg>
  );
}

const hair: Record<PersonId, string> = {
  dana: "M30 74Q22 22 60 20T90 74Q96 40 60 38T30 74z",
  b: "M34 52Q30 20 60 20T86 52Q80 34 60 34T34 52z",
  rose: "M28 98Q18 18 60 18T92 98H80V50Q66 34 40 50V98z",
  mya: "M34 56Q28 24 60 24T86 56Q78 36 60 36T34 56zM60 4a13 13 0 1 1 0 26 13 13 0 0 1 0-26z",
};

/** A pencil sketch that gets painted in as someone's list gets done. */
function Portrait({ who }: { who: PersonId }) {
  const done = useDone()(who);
  const c = paint[who];
  return (
    <svg
      className="gw-face"
      viewBox="0 0 120 140"
      preserveAspectRatio="xMidYMin slice"
      aria-label={`${personById[who].name}, ${done} of 3 painted`}
    >
      <rect width="120" height="140" fill={done > 0 ? c : "#f1e8d5"} />
      <g stroke="#2a2118" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
        <path d="M14 140q4-34 46-34t46 34z" fill={done > 1 ? "#f1e8d5" : "none"} />
        <ellipse cx="60" cy="66" rx="25" ry="32" fill={done > 2 ? "#ffd84d" : "#f1e8d5"} />
        <path d={hair[who]} fill={done > 1 ? "#2a2118" : "#f1e8d5"} />
        <path d="M50 64v3M70 64v3M60 68l-3 9h5M51 85q9 7 18 0" fill="none" />
      </g>
    </svg>
  );
}

const Frame = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <span className={`gw-frame ${className}`}>{children}</span>
);

function Home() {
  const { toBuy } = useNews();
  return (
    <div className="home">
      <div className="gw-main">
        <Jump to="food" className="gw-hang">
          <Frame className="gw-gold">
            <Food day={0} />
          </Frame>
        </Jump>
        <div className="gw-label">
          <h1>{stories[0]!.head}</h1>
          <p>B, after a recipe on the box. {days[0]!.meal.note}, on tortilla.</p>
        </div>
      </div>
      <div className="gw-portraits">
        {people.map((p) => (
          <Jump key={p.id} to="todos" who={p.id} className="gw-hang">
            <Frame>
              <Portrait who={p.id} />
            </Frame>
            <b>{p.name}</b>
          </Jump>
        ))}
      </div>
      <Block to="calendar" title="Today's program" note={nowLabel} className="gw-card">
        <Events day={0} rest />
      </Block>
      <Block to="food" title="Acquisitions" note={`${toBuy} wanted →`} className="gw-card gw-buy">
        <Groceries limit={4} />
      </Block>
      <div className="gw-week scroller">
        {days.slice(1).map((d, i) => (
          <Jump key={d.dow} to="calendar" day={i + 1} className="gw-hang">
            <Frame>
              <Abstract day={i + 1} />
            </Frame>
            <b>{d.dow}</b>
          </Jump>
        ))}
      </div>
    </div>
  );
}

export function Gallerywall({ view }: { view: View }) {
  return (
    <Concept
      view={view}
      theme="p-gw"
      labels={["Lobby", "Calendar", "Food", "Portraits"]}
      home={<Home />}
      calendar={
        <CalendarPage
          grid="none"
          title="Seven days, in color"
          dayArt={(i) => (
            <Frame>
              <Abstract day={i} />
            </Frame>
          )}
        />
      }
      food={<FoodPage title="Still lifes" listTitle="Acquisitions" />}
      todos={
        <TodosPage
          title="Portraits in progress"
          poster={(who) => (
            <Frame>
              <Portrait who={who} />
            </Frame>
          )}
        />
      }
    />
  );
}
