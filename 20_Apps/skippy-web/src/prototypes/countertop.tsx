import { CalendarDays, House, ListChecks, Plus, ShoppingBasket } from "lucide-react";
import { useState } from "react";
import {
  ampm,
  days,
  groceriesLeft,
  nowLabel,
  people,
  personById,
  today,
  todosLeft,
  upcoming,
  whoLabel,
} from "./data";
import { GroceryList, TodoList, Who } from "./kit";

export function Taco() {
  return (
    <svg className="ct-taco" viewBox="0 0 200 130" aria-hidden="true">
      <ellipse cx="100" cy="114" rx="94" ry="14" fill="#b5301c" />
      <path d="M34 92C34 40 70 12 112 12s72 34 72 80z" fill="#d9962a" />
      <path
        d="M22 74c6-12 16-6 20-16s16-6 20-17 18-3 25-12 17 0 25-5 16 4 24 4 10 11 19 14 8 14 15 20 2 14 8 20z"
        fill="#4f9d3a"
      />
      <g fill="#8d3b1d">
        <circle cx="52" cy="66" r="11" />
        <circle cx="76" cy="46" r="12" />
        <circle cx="104" cy="36" r="12" />
        <circle cx="132" cy="42" r="11" />
      </g>
      <g fill="#fff0c2">
        <rect x="58" y="36" width="24" height="6" rx="3" transform="rotate(-30 58 36)" />
        <rect x="92" y="24" width="26" height="6" rx="3" transform="rotate(14 92 24)" />
        <rect x="126" y="30" width="24" height="6" rx="3" transform="rotate(38 126 30)" />
      </g>
      <path d="M12 106c0-46 34-74 76-74s76 28 76 74z" fill="#f7c04a" />
      <path d="M12 106c0-46 34-74 76-74 8 0 15 1 22 3-44 2-74 30-74 71z" fill="#ffd87a" />
      <g fill="#d9962a">
        <circle cx="70" cy="70" r="4" />
        <circle cx="106" cy="62" r="3" />
        <circle cx="128" cy="86" r="4" />
        <circle cx="88" cy="92" r="3" />
      </g>
    </svg>
  );
}

function Agenda() {
  return (
    <ul className="ct-agenda">
      {upcoming.map((e) => (
        <li key={e.title}>
          <time>{ampm(e.start)}</time>
          <b>{e.title}</b>
          <Who ids={e.who} />
        </li>
      ))}
    </ul>
  );
}

function Week() {
  return (
    <div className="ct-week">
      {days.map((d, i) => (
        <div key={d.dow} className="ct-day" data-today={i === 0}>
          <div className="ct-date">
            <span>{i === 0 ? "Today" : d.short}</span>
            <b>{d.date}</b>
          </div>
          <ul>
            {(i === 0 ? upcoming.slice(0, 3) : d.events).map((e) => (
              <li key={e.title} data-who={e.who.length === 1 ? e.who[0] : undefined}>
                {e.title}
              </li>
            ))}
          </ul>
          <em>{d.meal.name}</em>
        </div>
      ))}
    </div>
  );
}

function Dinner() {
  return (
    <section className="ct-tile ct-dinner">
      <div>
        <h2>Tonight</h2>
        <p className="ct-big">{today.meal.name}</p>
        <p>6:30, B is cooking</p>
      </div>
      <Taco />
    </section>
  );
}

function Groceries() {
  return (
    <section className="ct-tile ct-groc">
      <header>
        <h2>Groceries</h2>
        <span>{groceriesLeft} to buy</span>
        <button type="button" aria-label="Add a grocery item">
          <Plus />
        </button>
      </header>
      <div className="ct-scroll">
        <GroceryList />
      </div>
    </section>
  );
}

export function CountertopWall() {
  return (
    <div className="proto p-ct" data-view="wall">
      <nav className="ct-dock" aria-label="Sections">
        <button type="button" data-on="true" aria-label="Home">
          <House />
        </button>
        <button type="button" aria-label="Calendar">
          <CalendarDays />
        </button>
        <button type="button" aria-label="Food">
          <ShoppingBasket />
        </button>
        <button type="button" aria-label="To-dos">
          <ListChecks />
        </button>
        <button type="button" className="ct-more" aria-label="Add a tile">
          <Plus />
        </button>
      </nav>
      <section className="ct-tile ct-cal">
        <header>
          <h1>Friday, December 11</h1>
          <strong>{nowLabel}</strong>
        </header>
        <Week />
      </section>
      <section className="ct-tile ct-next">
        <h2>Coming up</h2>
        <Agenda />
      </section>
      <Dinner />
      <Groceries />
      <div className="ct-people">
        {people.map((p) => (
          <section key={p.id} className="ct-tile ct-person" data-who={p.id}>
            <h2>
              <Who ids={[p.id]} /> {p.name}
            </h2>
            <TodoList who={p.id} />
          </section>
        ))}
      </div>
    </div>
  );
}

const tabs = [
  ["Home", House],
  ["Calendar", CalendarDays],
  ["Food", ShoppingBasket],
  ["To-dos", ListChecks],
] as const;

export function CountertopPhone() {
  const [tab, setTab] = useState<string>("Home");
  const next = upcoming[1]!;
  return (
    <div className="proto p-ct ct-phone" data-view="phone">
      <div className="ct-page">
        <header className="ct-phead">
          <h1>{tab === "Home" ? "Friday, Dec 11" : tab}</h1>
          <strong>{nowLabel}</strong>
        </header>
        {tab === "Home" && (
          <>
            <section className="ct-tile ct-nextup" data-who={next.who[0]}>
              <h2>Next up at {ampm(next.start)}</h2>
              <p className="ct-big">{next.title}</p>
              <p>
                {whoLabel(next.who)}, until {ampm(next.end)}
              </p>
            </section>
            <Dinner />
            <div className="ct-pair">
              <section className="ct-tile ct-groc">
                <h2>Groceries</h2>
                <p className="ct-big">{groceriesLeft}</p>
                <p>things to buy</p>
              </section>
              <section className="ct-tile">
                <h2>To-dos</h2>
                <p className="ct-big">{todosLeft}</p>
                <p>left today</p>
              </section>
            </div>
            <section className="ct-tile ct-next">
              <h2>Later today</h2>
              <Agenda />
            </section>
          </>
        )}
        {tab === "Calendar" &&
          days.map((d, i) => (
            <section key={d.dow} className="ct-tile ct-next">
              <h2>
                {d.dow}, {d.date}
              </h2>
              <ul className="ct-agenda">
                {(i === 0 ? upcoming : d.events).map((e) => (
                  <li key={e.title}>
                    <time>{ampm(e.start)}</time>
                    <b>{e.title}</b>
                    <Who ids={e.who} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        {tab === "Food" && (
          <>
            <section className="ct-tile ct-menu">
              <h2>Dinners</h2>
              {days.map((d) => (
                <p key={d.dow}>
                  <span>{d.short}</span>
                  <b>{d.meal.name}</b>
                  <span>{d.meal.cook ? personById[d.meal.cook].name : "Out"}</span>
                </p>
              ))}
            </section>
            <Groceries />
          </>
        )}
        {tab === "To-dos" &&
          people.map((p) => (
            <section key={p.id} className="ct-tile ct-person" data-who={p.id}>
              <h2>
                <Who ids={[p.id]} /> {p.name}
              </h2>
              <TodoList who={p.id} />
            </section>
          ))}
      </div>
      <nav className="ct-tabs" aria-label="Sections">
        {tabs.map(([label, Icon]) => (
          <button key={label} type="button" data-on={tab === label} onClick={() => setTab(label)}>
            <Icon />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
