import {
  clock,
  days,
  groceriesLeft,
  nowLabel,
  people,
  type Person,
  type PersonId,
  todos,
  upcoming,
} from "./data";
import { GroceryList, TodoList } from "./kit";

function Meeple({ id, label }: { id: PersonId; label: string }) {
  return (
    <svg className="gn-meeple" viewBox="0 0 60 60" data-who={id} aria-label={label}>
      <path
        d="M30 3c8 0 12 5 12 11 0 3-1 5-2 7 8 3 17 7 17 12s-4 6-9 5l-5-1c1 6 8 11 8 17 0 3-2 4-5 4H36c-3 0-4-6-6-6s-3 6-6 6H14c-3 0-5-1-5-4 0-6 7-11 8-17l-5 1c-5 1-9 0-9-5s9-9 17-12c-1-2-2-4-2-7C18 8 22 3 30 3z"
        fill="var(--me)"
        stroke="#1d0f4d"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <text x="30" y="37" textAnchor="middle">
        {label}
      </text>
    </svg>
  );
}

function Space({ i }: { i: number }) {
  const d = days[i]!;
  const events = i === 0 ? upcoming.slice(0, 0) : d.events.slice(0, 2);
  return (
    <div className="gn-space" data-n={i} data-today={i === 0}>
      <b>
        {i === 0 ? "Today" : d.short} {d.date}
      </b>
      {i === 0 ? (
        <div className="gn-crew">
          {people.map((p) => (
            <Meeple key={p.id} id={p.id} label={p.initial} />
          ))}
        </div>
      ) : (
        events.map((e) => (
          <span key={e.title}>
            {clock(e.start)} {e.title}
          </span>
        ))
      )}
      <em>{d.meal.name}</em>
    </div>
  );
}

function Player({ p }: { p: Person }) {
  const list = todos[p.id];
  const done = list.filter((t) => t.done).length;
  return (
    <section className="gn-card" data-who={p.id}>
      <header>
        <Meeple id={p.id} label={p.initial} />
        <h2>{p.name}</h2>
        <span className="gn-stars" aria-label={`${done} of ${list.length} done`}>
          {list.map((t, i) => (
            <svg key={t.text} viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M12 2l3 6.6 7 .8-5.2 4.8 1.4 7L12 17.7 5.8 21.2l1.4-7L2 9.4l7-.8z"
                fill={i < done ? "#ffd21f" : "#0000"}
                stroke="#1d0f4d"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
          ))}
        </span>
      </header>
      <TodoList who={p.id} />
    </section>
  );
}

function Turns() {
  return (
    <ul className="gn-turns">
      {upcoming.map((e) => (
        <li key={e.title}>
          <time>{clock(e.start)}</time>
          {e.title}
          <span>
            {e.who.map((w) => (
              <Meeple key={w} id={w} label={people.find((p) => p.id === w)!.initial} />
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function GamenightWall() {
  return (
    <div className="proto p-gn" data-view="wall">
      <div className="gn-board">
        <svg viewBox="0 0 936 400" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M110 105H800q80 0 80 95t-80 95H110"
            fill="none"
            stroke="#2d1a7a"
            strokeWidth="64"
            strokeLinecap="round"
          />
          <path
            d="M110 105H800q80 0 80 95t-80 95H110"
            fill="none"
            stroke="#fff"
            strokeWidth="5"
            strokeDasharray="2 20"
            strokeLinecap="round"
          />
        </svg>
        {days.map((d, i) => (
          <Space key={d.dow} i={i} />
        ))}
        <div className="gn-finish">
          <b>Finish</b>
          <span>Mya's last final</span>
        </div>
      </div>
      <aside className="gn-loot">
        <header>
          <h2>Loot list</h2>
          <span>{groceriesLeft} to find</span>
        </header>
        <GroceryList />
      </aside>
      <div className="gn-cards">
        <section className="gn-now">
          <header>
            <h2>Next turns</h2>
            <span>{nowLabel}</span>
          </header>
          <Turns />
        </section>
        {people.map((p) => (
          <Player key={p.id} p={p} />
        ))}
      </div>
    </div>
  );
}

export function GamenightPhone() {
  return (
    <div className="proto p-gn gn-phone" data-view="phone">
      <section className="gn-now">
        <header>
          <h2>Next turns</h2>
          <span>{nowLabel}</span>
        </header>
        <Turns />
      </section>
      <div className="snap gn-hand">
        {people.map((p) => (
          <Player key={p.id} p={p} />
        ))}
      </div>
      <div className="gn-path">
        <svg viewBox="0 0 390 910" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M120 60C120 130 270 110 270 195S120 250 120 325 270 380 270 455 120 510 120 585 270 640 270 715 120 770 120 845"
            fill="none"
            stroke="#2d1a7a"
            strokeWidth="52"
            strokeLinecap="round"
          />
          <path
            d="M120 60C120 130 270 110 270 195S120 250 120 325 270 380 270 455 120 510 120 585 270 640 270 715 120 770 120 845"
            fill="none"
            stroke="#fff"
            strokeWidth="5"
            strokeDasharray="2 18"
            strokeLinecap="round"
          />
        </svg>
        {days.map((d, i) => (
          <Space key={d.dow} i={i} />
        ))}
      </div>
      <section className="gn-loot">
        <header>
          <h2>Loot list</h2>
          <span>{groceriesLeft} to find</span>
        </header>
        <GroceryList />
      </section>
    </div>
  );
}
