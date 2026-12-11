import { clock, days, nowLabel, people, personById, today, whoLabel } from "./data";
import { GroceryList, TodoList, Who } from "./kit";

const color = { dana: "var(--dana)", b: "var(--b)", rose: "var(--rose)", mya: "var(--mya)" };

/* Like a real metro map, the diagram is about order, not distance: stations are evenly spaced. */
const wallLines = [
  ["dana", "M0 78H890L992 180H1280"],
  ["b", "M0 154H764L804 194H1280"],
  ["rose", "M0 238H774L804 208H1280"],
  ["mya", "M0 322H890L990 222H1280"],
] as const;

const wallStops: {
  x: number;
  y: number;
  i: number;
  tx?: number;
  ty: number;
  hub?: [number, number];
}[] = [
  { i: 0, x: 96, y: 238, ty: 270 },
  { i: 1, x: 236, y: 154, ty: 186 },
  { i: 2, x: 376, y: 78, ty: 110 },
  { i: 3, x: 520, y: 322, ty: 354 },
  { i: 4, x: 672, y: 238, ty: 270 },
  { i: 5, x: 856, y: 201, ty: 254, hub: [194, 208] },
  { i: 6, x: 1040, y: 201, ty: 264, hub: [180, 222] },
  { i: 7, x: 1186, y: 201, ty: 264, hub: [180, 222] },
];

export function MetroWall() {
  return (
    <div className="proto p-mt" data-view="wall">
      <header className="mt-sign">
        <h1>Friday service</h1>
        <span>December 11</span>
        <strong>{nowLabel}</strong>
      </header>
      <svg className="mt-map" viewBox="0 0 1280 400" aria-label="Today's plans as a metro map">
        <rect x="0" y="0" width="604" height="400" fill="#eceef0" />
        <text x="14" y="388" className="mt-small">
          Earlier today
        </text>
        {wallLines.map(([id, d]) => (
          <path
            key={id}
            d={d}
            fill="none"
            stroke={color[id]}
            strokeWidth="13"
            strokeLinejoin="round"
          />
        ))}
        {people.map((p, i) => (
          <g key={p.id} transform={`translate(30 ${[78, 154, 238, 322][i]})`}>
            <circle r="19" fill={color[p.id]} stroke="#fff" strokeWidth="3" />
            <text textAnchor="middle" y="7" className="mt-bullet">
              {p.initial}
            </text>
          </g>
        ))}
        <path
          d="M604 30V400"
          stroke="#111"
          strokeWidth="3"
          strokeDasharray="2 7"
          strokeLinecap="round"
        />
        <g transform="translate(604 24)">
          <rect x="-62" y="-18" width="124" height="34" rx="6" fill="#111" />
          <text textAnchor="middle" y="5" className="mt-now">
            You are here
          </text>
        </g>
        {wallStops.map((s) => {
          const e = today.events[s.i]!;
          return (
            <g key={s.i}>
              {s.hub ? (
                <rect
                  x={s.x - 13}
                  y={s.hub[0] - 14}
                  width="26"
                  height={s.hub[1] - s.hub[0] + 28}
                  rx="13"
                  fill="#fff"
                  stroke="#111"
                  strokeWidth="5"
                />
              ) : (
                <circle cx={s.x} cy={s.y} r="11" fill="#fff" stroke="#111" strokeWidth="4.5" />
              )}
              <text x={s.x} y={s.ty} textAnchor="middle" className={s.hub ? "mt-hub" : "mt-stop"}>
                {e.title}
              </text>
              <text x={s.x} y={s.ty + (s.hub ? 24 : 21)} textAnchor="middle" className="mt-time">
                {clock(e.start)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="mt-boards">
        {people.map((p) => (
          <section key={p.id} className="mt-line" data-who={p.id}>
            <h2>
              <Who ids={[p.id]} /> {p.name} line
            </h2>
            <TodoList who={p.id} />
          </section>
        ))}
        <section className="mt-groc">
          <h2>Groceries</h2>
          <GroceryList />
        </section>
      </div>
      <footer className="mt-week">
        {days.map((d, i) => (
          <div key={d.dow}>
            <b>{i === 0 ? "Tonight" : d.short}</b> {d.meal.name}
          </div>
        ))}
      </footer>
    </div>
  );
}

const phoneLines = [
  ["dana", "M30 0V392L78 440V620"],
  ["b", "M62 0V306L92 336V620"],
  ["rose", "M136 0V306L106 336V620"],
  ["mya", "M168 0V392L120 440V620"],
] as const;

const phoneStops = [
  { i: 3, y: 130, xs: [168] },
  { i: 4, y: 246, xs: [136] },
  { i: 5, y: 362, xs: [92, 106] },
  { i: 6, y: 478, xs: [78, 120] },
  { i: 7, y: 580, xs: [78, 120] },
];

export function MetroPhone() {
  return (
    <div className="proto p-mt mt-phone" data-view="phone">
      <header className="mt-sign">
        <h1>Friday service</h1>
        <strong>{nowLabel}</strong>
      </header>
      <svg viewBox="0 0 390 630" aria-label="Today's plans as a metro map">
        {phoneLines.map(([id, d]) => (
          <path
            key={id}
            d={d}
            fill="none"
            stroke={color[id]}
            strokeWidth="12"
            strokeLinejoin="round"
          />
        ))}
        {people.map((p, i) => (
          <g key={p.id} transform={`translate(${[30, 62, 136, 168][i]} 34)`}>
            <circle r="17" fill={color[p.id]} stroke="#fff" strokeWidth="3" />
            <text textAnchor="middle" y="6" className="mt-bullet">
              {p.initial}
            </text>
          </g>
        ))}
        <path
          d="M0 186H258"
          stroke="#111"
          strokeWidth="3"
          strokeDasharray="2 7"
          strokeLinecap="round"
        />
        <rect x="258" y="169" width="116" height="34" rx="6" fill="#111" />
        <text x="316" y="192" textAnchor="middle" className="mt-now">
          You are here
        </text>
        {phoneStops.map((s) => {
          const e = today.events[s.i]!;
          const x1 = s.xs[0]!;
          const x2 = s.xs.at(-1)!;
          return (
            <g key={s.i}>
              {s.xs.length > 1 ? (
                <rect
                  x={x1 - 14}
                  y={s.y - 13}
                  width={x2 - x1 + 28}
                  height="26"
                  rx="13"
                  fill="#fff"
                  stroke="#111"
                  strokeWidth="5"
                />
              ) : (
                <circle cx={x1} cy={s.y} r="11" fill="#fff" stroke="#111" strokeWidth="4.5" />
              )}
              <text x="196" y={s.y - 1} className="mt-hub">
                {e.title}
              </text>
              <text x="196" y={s.y + 21} className="mt-time">
                {clock(e.start)}, {whoLabel(e.who)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="mt-stack">
        {people.map((p) => (
          <section key={p.id} className="mt-line" data-who={p.id}>
            <h2>
              <Who ids={[p.id]} /> {p.name} line
            </h2>
            <TodoList who={p.id} />
          </section>
        ))}
        <section className="mt-groc">
          <h2>Groceries</h2>
          <GroceryList />
        </section>
        <section className="mt-dinners">
          <h2>Dinners</h2>
          {days.map((d) => (
            <p key={d.dow}>
              <b>{d.short}</b> {d.meal.name}
              <span>{d.meal.cook ? personById[d.meal.cook].name : "Out"}</span>
            </p>
          ))}
        </section>
      </div>
    </div>
  );
}
