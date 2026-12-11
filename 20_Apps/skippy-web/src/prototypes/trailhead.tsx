import { days, nowLabel, people, type PersonId, personById } from "./data";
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
  hoursOn,
  stories,
  useDone,
  useNews,
} from "./news";

const peakColors = ["#7b2d52", "#2f5f7a", "#a8443f", "#3e7d6d", "#7b2d52", "#2f5f7a", "#a8443f"];

/** Seven peaks, one per day. Height is hours of plans. */
function Range({ pick }: { pick?: boolean }) {
  const { day, setDay, go } = useNews();
  return (
    <div className="th-range hero scroller">
      <div className="th-scene">
        <svg viewBox="0 0 1100 380" preserveAspectRatio="none" aria-hidden="true">
          <rect width="1100" height="380" fill="#f7b24a" />
          <path d="M0 0H1100V130H0z" fill="#ee7f3c" />
          <circle cx="880" cy="118" r="78" fill="#fff0b8" />
          <path d="M0 280q160-90 330-40t320-50 450 40v150H0z" fill="#e0684a" opacity=".55" />
          {days.map((d, i) => {
            const cx = 80 + i * 157;
            const top = 268 - hoursOn(i) * 22;
            const w = 130 + hoursOn(i) * 7;
            return (
              <g key={d.dow} opacity={pick && i !== day ? 0.55 : 1}>
                <path d={`M${cx - w} 380L${cx} ${top}L${cx + w} 380z`} fill={peakColors[i]} />
                <path
                  d={`M${cx} ${top}L${cx + w} 380H${cx + 14}L${cx + 22} ${top + 70}z`}
                  fill="#0003"
                />
                <path
                  d={`M${cx} ${top}L${cx + w * 0.22} ${top + (380 - top) * 0.22}L${cx + w * 0.08} ${top + (380 - top) * 0.17}L${cx} ${top + (380 - top) * 0.28}L${cx - w * 0.09} ${top + (380 - top) * 0.17}L${cx - w * 0.22} ${top + (380 - top) * 0.22}z`}
                  fill="#fff5da"
                />
              </g>
            );
          })}
          <path d="M0 342q140-30 300-10t330-8 470 4v52H0z" fill="#1f4a3a" />
          <g fill="#16382c">
            {Array.from({ length: 34 }, (_, i) => (
              <path
                key={i}
                d={`M${i * 34} 380l14-${44 + ((i * 37) % 30)} 14 ${44 + ((i * 37) % 30)}z`}
              />
            ))}
          </g>
        </svg>
        {days.map((d, i) => (
          <button
            key={d.dow}
            type="button"
            className="th-flag"
            data-on={pick ? i === day : i === 0}
            style={{
              left: `${((80 + i * 157) / 1100) * 100}%`,
              top: `${((268 - hoursOn(i) * 22) / 380) * 100}%`,
            }}
            onClick={() => (pick ? setDay(i) : go("calendar", { day: i }))}
          >
            {i === 0 ? "Today" : d.short}
          </button>
        ))}
      </div>
    </div>
  );
}

function Badge({ who }: { who: PersonId }) {
  const done = useDone()(who);
  return (
    <svg
      className="th-badge"
      viewBox="0 0 120 120"
      data-who={who}
      aria-label={`${done} of 3 earned`}
    >
      <circle
        cx="60"
        cy="60"
        r="56"
        fill="#f6e2b3"
        stroke="var(--me)"
        strokeWidth="7"
        strokeDasharray="5 3"
      />
      <circle cx="60" cy="60" r="47" fill="var(--me)" />
      <path d="M22 84l24-40 14 20 12-16 26 36q-16 22-38 22t-38-22z" fill="#0004" />
      <text x="60" y="66" textAnchor="middle" fontSize="36" fill="#fff5da">
        {personById[who].initial}
      </text>
      {[0, 1, 2].map((i) => (
        <path
          key={i}
          transform={`translate(${36 + i * 24} 86)`}
          d="M0-9l2.8 5.8 6.4.8-4.7 4.4 1.2 6.3L0 4.3l-5.7 3 1.2-6.3-4.7-4.4 6.4-.8z"
          fill={i < done ? "#ffd84d" : "#0000"}
          stroke="#fff5da"
          strokeWidth="1.5"
        />
      ))}
    </svg>
  );
}

function Home() {
  const { toBuy } = useNews();
  return (
    <div className="home">
      <Range />
      <header className="th-title">
        <h1>{stories[0]!.head}</h1>
        <p>Friday, {nowLabel}</p>
      </header>
      <Block to="calendar" title="Today's route" className="th-route">
        <Events day={0} rest />
      </Block>
      <Block to="todos" title="Trail crew" note="All badges →" className="th-crew">
        <div className="th-badges">
          {people.map((p) => (
            <Jump key={p.id} to="todos" who={p.id} className="th-who">
              <Badge who={p.id} />
              {p.name}
            </Jump>
          ))}
        </div>
      </Block>
      <Block to="food" title="Pack list" note={`${toBuy} to pack →`} className="th-pack">
        <Groceries limit={10} />
      </Block>
    </div>
  );
}

export function Trailhead({ view }: { view: View }) {
  return (
    <Concept
      view={view}
      theme="p-th"
      labels={["Lookout", "Trail map", "Camp food", "Badges"]}
      home={<Home />}
      calendar={<CalendarPage title="Trail map" grid="none" hero={<Range pick />} />}
      food={<FoodPage title="Camp kitchen" listTitle="Pack list" />}
      todos={<TodosPage title="Merit badges" poster={(who) => <Badge who={who} />} />}
    />
  );
}
