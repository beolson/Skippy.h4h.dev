import { days, now, nowLabel, people, personById, type PersonId, upcoming } from "./data";
import {
  Block,
  CalendarPage,
  Concept,
  Events,
  FoodPage,
  Groceries,
  Jump,
  TodosPage,
  Week,
  type View,
  stories,
  useDone,
  useNews,
} from "./news";

const x = (h: number) => 70 + ((h - 15) / 7) * 940;

function Tuner() {
  return (
    <div className="st-glass scroller">
      <svg viewBox="0 0 1080 220" aria-label="Today on the tuner dial">
        <path d="M40 130H1040" stroke="#ffb13b" strokeWidth="2" />
        {Array.from({ length: 29 }, (_, i) => (
          <path
            key={i}
            d={`M${x(15 + i / 4)} 130v${i % 4 ? 12 : 24}`}
            stroke="#ffb13b"
            strokeWidth={i % 4 ? 1.5 : 3}
          />
        ))}
        {[3, 4, 5, 6, 7, 8, 9, 10].map((h) => (
          <text key={h} x={x(12 + h)} y="180" textAnchor="middle" fill="#ffb13b" fontSize="22">
            {h}
          </text>
        ))}
        <text x="40" y="207" fill="#ffb13b" fontSize="16">
          PM
        </text>
        {upcoming.map((e, i) => (
          <g key={e.title} fill="#ffe3ad">
            <path
              d={`M${x(e.start)} 124H${x(e.end) - 8}`}
              stroke={e.who.length === 4 ? "#fff3d6" : `var(--${e.who[0]})`}
              strokeWidth="8"
              strokeLinecap="round"
            />
            <path d={`M${x(e.start)} 124V${i % 2 ? 92 : 50}`} stroke="#ffe3ad" strokeWidth="1.5" />
            <text x={i === 0 ? x(now) + 12 : x(e.start) + 8} y={i % 2 ? 102 : 60} fontSize="22">
              {e.title}
            </text>
          </g>
        ))}
        <path d={`M${x(now)} 14V200`} stroke="#ff3d2e" strokeWidth="5" strokeLinecap="round" />
        <text x={x(now) + 12} y="32" fill="#ff7a6b" fontSize="22">
          Now, {nowLabel}
        </text>
      </svg>
    </div>
  );
}

function Meter({ who }: { who: PersonId }) {
  const done = useDone()(who);
  return (
    <svg className="st-vu" viewBox="0 0 200 120" aria-label={`${done} of 3 done`}>
      <rect width="200" height="120" rx="8" fill="#fff1cf" />
      <path d="M30 78A100 100 0 0 1 140 47" fill="none" stroke="#222" strokeWidth="3" />
      <path d="M140 47A100 100 0 0 1 170 78" fill="none" stroke="#e0301e" strokeWidth="8" />
      {[0, 1, 2, 3].map((n) => (
        <text
          key={n}
          x={[26, 70, 124, 172][n]}
          y={[68, 38, 38, 68][n]}
          textAnchor="middle"
          fontSize="18"
          fill="#222"
        >
          {n}
        </text>
      ))}
      <text x="12" y="106" fontSize="21" fill="#222">
        {personById[who].name}
      </text>
      <path
        className="st-needle"
        d="M100 122V40"
        stroke="#111"
        strokeWidth="3"
        style={{ rotate: `${-42 + done * 28}deg` }}
      />
      <circle cx="100" cy="122" r="14" fill="#222" />
    </svg>
  );
}

function Cassette({ day, label }: { day: number; label?: string }) {
  return (
    <svg className="st-tape" viewBox="0 0 240 152" aria-hidden="true">
      <rect x="2" y="2" width="236" height="148" rx="12" fill="#26221f" />
      <rect x="16" y="14" width="208" height="92" rx="6" fill="#f7efdd" />
      <rect x="16" y="50" width="208" height="14" fill="#e0301e" />
      <rect x="16" y="64" width="208" height="14" fill="#f08a24" />
      <rect x="16" y="78" width="208" height="14" fill="#f5c542" />
      <text x="120" y="42" textAnchor="middle" fontSize="23" fill="#26221f">
        {label ?? days[day]!.meal.name}
      </text>
      <rect x="62" y="56" width="116" height="40" rx="20" fill="#26221f" />
      {[84, 156].map((c) => (
        <circle
          key={c}
          cx={c}
          cy="76"
          r="13"
          fill="#f7efdd"
          stroke="#8a8378"
          strokeWidth="5"
          strokeDasharray="4 4"
        />
      ))}
      <path d="M50 150l10-30h120l10 30" fill="#3a3531" />
    </svg>
  );
}

function Home() {
  const { toBuy } = useNews();
  return (
    <div className="home">
      <Tuner />
      <div className="st-meters">
        {people.map((p) => (
          <Jump key={p.id} to="todos" who={p.id} className="st-meter">
            <Meter who={p.id} />
          </Jump>
        ))}
      </div>
      <Jump to="food" className="st-deck">
        <Cassette day={0} />
        <b>Now playing: {stories[0]!.head}</b>
        <span>B cooks, movie to follow</span>
      </Jump>
      <Block to="food" title="Groceries" note={`${toBuy} left →`} className="st-list">
        <Groceries limit={6} />
      </Block>
      <div className="strip st-presets">
        {days.map((d, i) => (
          <Jump key={d.dow} to="calendar" day={i} className="st-preset">
            <b>{i === 0 ? "Today" : d.short}</b>
            <span>{d.events.at(-1)!.title}</span>
          </Jump>
        ))}
      </div>
      <Block to="calendar" title="Up next" className="only-phone">
        <Events day={0} rest />
      </Block>
    </div>
  );
}

export function Stereo({ view }: { view: View }) {
  return (
    <Concept
      view={view}
      theme="p-st"
      home={<Home />}
      calendar={<CalendarPage title="Tuner" grid="none" hero={<Week />} />}
      food={<FoodPage title="Tape deck" dayArt={(i) => <Cassette day={i} label=" " />} />}
      todos={<TodosPage title="Levels" poster={(who) => <Meter who={who} />} />}
    />
  );
}
