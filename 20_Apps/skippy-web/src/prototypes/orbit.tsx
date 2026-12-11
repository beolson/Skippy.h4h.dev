import { ampm, clock, days, now, nowLabel, people, personById, today, upcoming } from "./data";
import { GroceryList, TodoList, Who } from "./kit";

/* 6 AM to midnight swept across 300 degrees, with the gap at the bottom. */
const FROM = 6;
const TO = 24;
const deg = (h: number) => ((h - FROM) / (TO - FROM)) * 300 - 150;
const at = (h: number, r: number) => {
  const a = (deg(h) * Math.PI) / 180;
  return `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
};
const arc = (a: number, b: number, r: number) =>
  `M${at(a, r)}A${r} ${r} 0 ${deg(b) - deg(a) > 180 ? 1 : 0} 1 ${at(b, r)}`;
const band = (a: number, b: number, r1: number, r2: number) =>
  `M${at(a, r2)}A${r2} ${r2} 0 0 1 ${at(b, r2)}L${at(b, r1)}A${r1} ${r1} 0 0 0 ${at(a, r1)}Z`;

const rings = [282, 246, 210, 174];
const color = { dana: "var(--dana)", b: "var(--b)", rose: "var(--rose)", mya: "var(--mya)" };

function Dial({ id }: { id: string }) {
  return (
    <svg className="or-dial" viewBox="-340 -340 680 640" aria-label="Today on a dial">
      {[6, 9, 12, 15, 18, 21, 24].map((h) => {
        const [x, y] = at(h, 322).split(" ");
        return (
          <text key={h} x={x} y={Number(y) + 6} textAnchor="middle" className="or-hour">
            {h === 12 ? "noon" : h === 24 ? "12" : h % 12}
          </text>
        );
      })}
      {people.map((p, i) => (
        <g key={p.id}>
          <path d={arc(FROM, TO, rings[i]!)} className="or-track" />
          <path d={arc(FROM, now, rings[i]!)} className="or-past" />
        </g>
      ))}
      {today.events
        .filter((e) => e.who.length < 4)
        .flatMap((e) =>
          e.who.map((w) => {
            const r = rings[people.findIndex((p) => p.id === w)]!;
            const pid = `${id}-${w}-${e.start}`;
            return (
              <g key={pid} opacity={e.end < now ? 0.35 : 1}>
                <path d={arc(e.start + 0.2, e.end - 0.2, r)} className="or-arc" stroke={color[w]} />
                {!id.endsWith("p") && e.end > now && e.end - e.start >= 1.5 ? (
                  <>
                    <path id={pid} d={arc(e.start, e.end + 1, r - 5)} fill="none" />
                    <text className="or-label">
                      <textPath href={`#${pid}`} startOffset="4">
                        {e.title}
                      </textPath>
                    </text>
                  </>
                ) : null}
              </g>
            );
          }),
        )}
      {today.events
        .filter((e) => e.who.length === 4)
        .map((e, i) => {
          const mid = (e.start + e.end) / 2;
          const [x, y] = at(mid, 228).split(" ");
          return (
            <g key={e.title}>
              <path
                d={band(e.start + 0.04, e.end - 0.04, 158, 298)}
                fill={i === 0 ? "#ffe9b8" : "#ffcf70"}
              />
              <text
                transform={`translate(${x} ${y}) rotate(${deg(mid) - 90})`}
                textAnchor="middle"
                className="or-band"
                y="6"
              >
                {e.title}
              </text>
            </g>
          );
        })}
      {people.map((p, i) => {
        const [x, y] = at(FROM, rings[i]!).split(" ");
        return (
          <g key={p.id} transform={`translate(${x} ${y})`}>
            <circle r="15" fill={color[p.id]} />
            <text textAnchor="middle" y="5.5" className="or-init">
              {p.initial}
            </text>
          </g>
        );
      })}
      <g transform={`rotate(${deg(now)})`}>
        <path d="M0-152V-306" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
        <circle cy="-306" r="7" fill="#fff" />
      </g>
      <text textAnchor="middle" y="34" className="or-time">
        {nowLabel}
      </text>
      <text textAnchor="middle" y="-76" className="or-sub">
        Friday, Dec 11
      </text>
      <text textAnchor="middle" y="84" className="or-sub">
        Volleyball at 4
      </text>
    </svg>
  );
}

export function OrbitWall() {
  return (
    <div className="proto p-or" data-view="wall">
      <div className="or-side">
        {people.map((p) => (
          <section key={p.id} data-who={p.id} className="or-todo">
            <h2>{p.name}</h2>
            <TodoList who={p.id} />
          </section>
        ))}
      </div>
      <Dial id="or-w" />
      <div className="or-side">
        <section className="or-dinner">
          <h2>Dinner at 6:30</h2>
          <p className="or-big">{today.meal.name}</p>
          <p>{today.meal.note}</p>
        </section>
        <section>
          <h2>Groceries</h2>
          <GroceryList />
        </section>
      </div>
      <div className="or-week">
        {days.slice(1).map((d) => (
          <div key={d.dow}>
            <b>
              {d.short} {d.date}
            </b>
            <span>{d.events[0]!.title}</span>
            <em>{d.meal.name}</em>
          </div>
        ))}
      </div>
    </div>
  );
}

export function OrbitPhone() {
  return (
    <div className="proto p-or or-phone" data-view="phone">
      <Dial id="or-p" />
      <div className="or-sheet">
        <ul className="or-next">
          {upcoming.map((e) => (
            <li key={e.title}>
              <time>{ampm(e.start)}</time>
              <b>{e.title}</b>
              <Who ids={e.who} />
            </li>
          ))}
        </ul>
        <div className="snap or-cards">
          {people.map((p) => (
            <section key={p.id} data-who={p.id} className="or-todo">
              <h2>{p.name}</h2>
              <TodoList who={p.id} />
            </section>
          ))}
        </div>
        <section>
          <h2>Groceries</h2>
          <GroceryList />
        </section>
        <section>
          <h2>The week</h2>
          {days.slice(1).map((d) => (
            <p key={d.dow} className="or-wk">
              <b>{d.short}</b>
              <span>
                {clock(d.events[0]!.start)} {d.events[0]!.title}
              </span>
              <em>
                {d.meal.name}
                {d.meal.cook ? `, ${personById[d.meal.cook].name}` : ""}
              </em>
            </p>
          ))}
        </section>
      </div>
    </div>
  );
}
