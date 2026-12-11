import { clock, days, nowLabel, people, type PersonId, personById, upcoming } from "./data";
import {
  Block,
  CalendarPage,
  Concept,
  FoodPage,
  Groceries,
  Jump,
  TodosPage,
  type View,
  hoursOn,
  useDone,
  useNews,
} from "./news";

type Sky = "sun" | "partly" | "cloud" | "storm";

const skyFor = (day: number): Sky => {
  const h = hoursOn(day);
  return h < 2.5 ? "sun" : h < 3.6 ? "partly" : h < 6 ? "cloud" : "storm";
};
const words: Record<Sky, string> = {
  sun: "Wide open",
  partly: "A few plans",
  cloud: "Getting full",
  storm: "Packed",
};
const moods: Sky[] = ["storm", "cloud", "partly", "sun"];
const moodWords = ["Stormy", "Cloudy", "Clearing up", "All clear"];

function Weather({ sky }: { sky: Sky }) {
  return (
    <svg className="fo-icon" viewBox="0 0 120 100" aria-hidden="true">
      {sky === "sun" || sky === "partly" ? (
        <g fill="#ffc928" transform={sky === "sun" ? "translate(60 50)" : "translate(46 42)"}>
          {Array.from({ length: 10 }, (_, i) => (
            <path key={i} d="M-5-32L0-48 5-32z" transform={`rotate(${i * 36})`} />
          ))}
          <circle r="27" />
        </g>
      ) : null}
      {sky === "sun" ? null : (
        <path
          d="M34 78q-20 0-20-19 0-17 18-18 4-22 28-22 22 0 28 20 20 0 20 20 0 19-20 19z"
          fill={sky === "storm" ? "#56627a" : sky === "cloud" ? "#b4c3d6" : "#d6e2ef"}
        />
      )}
      {sky === "storm" ? <path d="M62 60L46 84h12l-6 16 22-26H62l8-14z" fill="#ffc928" /> : null}
    </svg>
  );
}

const x = (h: number) => 30 + ((h - 15) / 7) * 840;
const y = (n: number) => 180 - n * 34;

/** How many of the family are busy, hour by hour. */
function Curve() {
  const pts: [number, number][] = [
    [15, 1],
    [16, 1],
    [16.4, 2],
    [18, 2],
    [18.6, 4],
    [21.4, 4],
    [22, 0],
  ];
  const line = pts
    .map(([h, n], i) => {
      if (i === 0) return `M${x(h)} ${y(n)}`;
      const [ph, pn] = pts[i - 1]!;
      const mid = (x(ph) + x(h)) / 2;
      return `C${mid} ${y(pn)} ${mid} ${y(n)} ${x(h)} ${y(n)}`;
    })
    .join("");
  return (
    <div className="scroller">
      <svg className="fo-curve" viewBox="0 0 900 250" aria-label="Tonight, hour by hour">
        <path d={`${line}V196H30z`} fill="#ffc928" opacity=".35" />
        <path d={line} fill="none" stroke="#f5a300" strokeWidth="6" strokeLinecap="round" />
        {upcoming.map((e, i) => {
          const peak = e.who.length === 4;
          const ty = [116, 92, 150, 26, 26][i]!;
          return (
            <g key={e.title}>
              <path
                d={`M${x(e.start)} ${ty + 8}V196`}
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray="3 5"
                opacity=".6"
              />
              <text
                x={x(e.start) + (i === 3 ? -6 : 6)}
                y={ty}
                fontSize={peak ? 23 : 20}
                fill="currentColor"
                textAnchor={i === 3 ? "end" : "start"}
              >
                {e.title}
              </text>
              <text x={x(e.start)} y="228" fontSize="20" textAnchor="middle" fill="currentColor">
                {clock(e.start)}
              </text>
            </g>
          );
        })}
        <path d="M30 196H870" stroke="currentColor" strokeWidth="2" opacity=".5" />
      </svg>
    </div>
  );
}

const Mood = ({ who }: { who: PersonId }) => <Weather sky={moods[useDone()(who)]!} />;

function Outlook({ who }: { who: PersonId }) {
  const done = useDone()(who);
  return (
    <Jump to="todos" who={who} className="fo-person">
      <Weather sky={moods[done]!} />
      <span>
        <b>{personById[who].name}</b>
        {moodWords[done]}, {3 - done} to go
      </span>
    </Jump>
  );
}

function Home() {
  const { toBuy } = useNews();
  return (
    <div className="home">
      <header className="fo-now">
        <Weather sky={skyFor(0)} />
        <div>
          <p>Friday, {nowLabel}</p>
          <Jump to="food">
            <h1>Tacos by 6:30</h1>
          </Jump>
          <p>A busy evening clears into a movie by 7:30.</p>
        </div>
      </header>
      <Block to="todos" title="Outlook by person" className="fo-people">
        {people.map((p) => (
          <Outlook key={p.id} who={p.id} />
        ))}
      </Block>
      <Block to="calendar" title="How busy we'll be" className="fo-tonight">
        <Curve />
      </Block>
      <Block to="food" title="Groceries" note={`${toBuy} to buy →`} className="fo-buy">
        <Groceries limit={5} />
      </Block>
      <div className="strip fo-week">
        {days.map((d, i) => (
          <Jump key={d.dow} to="calendar" day={i} className="fo-day">
            <b>{i === 0 ? "Today" : d.short}</b>
            <Weather sky={skyFor(i)} />
            <span>{words[skyFor(i)]}</span>
          </Jump>
        ))}
      </div>
    </div>
  );
}

export function Forecast({ view }: { view: View }) {
  return (
    <Concept
      view={view}
      theme="p-fo"
      labels={["Now", "7-day", "Food", "Outlook"]}
      home={<Home />}
      calendar={
        <CalendarPage
          grid="none"
          title="7-day forecast"
          dayArt={(i) => <Weather sky={skyFor(i)} />}
        />
      }
      food={<FoodPage title="What's cooking" />}
      todos={<TodosPage title="Outlook by person" poster={(who) => <Mood who={who} />} />}
    />
  );
}
