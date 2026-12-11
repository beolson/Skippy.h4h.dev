import type { ReactNode } from "react";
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
  stories,
  useDone,
  useNews,
} from "./news";

const stampColors = ["#e8492f", "#1f5fbf", "#f2a51f", "#2c8f5b", "#7a4bb5", "#d63a78", "#158a94"];

function Stamp({ day, children }: { day: number; children?: ReactNode }) {
  return (
    <span className="am-stamp" style={{ "--c": stampColors[day] } as React.CSSProperties}>
      <span>
        <Food day={day} />
        {children}
      </span>
    </span>
  );
}

function Postmark() {
  return (
    <svg className="am-mark" viewBox="0 0 260 120" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="3.5">
        <circle cx="60" cy="60" r="54" />
        <circle cx="60" cy="60" r="38" />
        <path d="M114 30q20-12 40 0t40 0 40 0M120 52q18-10 36 0t40 0 40 0M120 74q18-10 36 0t40 0 40 0M114 96q20-10 40 0t40 0 40 0" />
      </g>
      <text x="60" y="56" textAnchor="middle" fontSize="19" fill="currentColor">
        Dec 11
      </text>
      <text x="60" y="78" textAnchor="middle" fontSize="19" fill="currentColor">
        {nowLabel}
      </text>
    </svg>
  );
}

/** The seal breaks (turns grey) once someone's letter is dealt with. */
function Seal({ who }: { who: PersonId }) {
  const done = useDone()(who);
  return (
    <span className="am-flap" data-who={who} aria-hidden="true">
      <svg viewBox="0 0 240 90" preserveAspectRatio="none">
        <path d="M0 0L120 74L240 0z" fill="#fff" stroke="#b9c3d4" strokeWidth="2" />
      </svg>
      <b style={{ opacity: done === 3 ? 0.25 : 1 }}>{personById[who].initial}</b>
    </span>
  );
}

function Home() {
  const { toBuy } = useNews();
  return (
    <div className="home">
      <Jump to="food" className="am-card">
        <span className="am-view">
          <Food day={0} />
          <b>Greetings from Friday</b>
        </span>
        <span className="am-back">
          <Postmark />
          <span className="am-note">
            Dear all,
            <br />
            {stories[0]!.head}! {stories[0]!.dek}
            <br />
            Love, Skippy
          </span>
        </span>
      </Jump>
      <Block to="calendar" title="Departures today" className="am-today">
        <Events day={0} rest />
      </Block>
      <div className="am-letters">
        {people.map((p) => (
          <section key={p.id} className="am-letter" data-who={p.id}>
            <Seal who={p.id} />
            <Jump to="todos" who={p.id} className="am-to">
              {p.name}
            </Jump>
            <Todos who={p.id} limit={2} />
          </section>
        ))}
      </div>
      <Block to="food" title="Send for" note={`${toBuy} items →`} className="am-parcel">
        <Groceries limit={6} />
      </Block>
      <div className="am-sheet strip">
        {days.slice(1).map((d, i) => (
          <Jump key={d.dow} to="food" day={i + 1} className="am-peel">
            <Stamp day={i + 1}>
              <em>{d.short}</em>
            </Stamp>
          </Jump>
        ))}
      </div>
    </div>
  );
}

export function Airmail({ view }: { view: View }) {
  return (
    <Concept
      view={view}
      theme="p-am"
      labels={["Mailbox", "Itinerary", "Stamps", "Letters"]}
      home={<Home />}
      calendar={<CalendarPage title="Itinerary" />}
      food={<FoodPage title="Stamp album" listTitle="Send for" dayArt={(i) => <Stamp day={i} />} />}
      todos={<TodosPage title="You've got mail" poster={(who) => <Seal who={who} />} />}
    />
  );
}
