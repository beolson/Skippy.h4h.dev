import { clock, days, monthNotes, people, personById, upcoming } from "./data";
import { GroceryList, TodoList, Who } from "./kit";

const letters = ["#e5383b", "#1c7ed6", "#f59f00", "#2b9348", "#e8437e", "#7b2cbf"];

function Magnets({ word }: { word: string }) {
  return (
    <div className="fr-letters" aria-label={word} role="img">
      {word.split("").map((l, i) => (
        <span
          key={`${l}${i}`}
          style={{
            color: letters[i % letters.length],
            transform: `rotate(${[-7, 5, -3, 8, -6, 4][i % 6]}deg) translateY(${[0, 5, -3, 3, 0, -4][i % 6]}px)`,
          }}
        >
          {l}
        </span>
      ))}
    </div>
  );
}

function Month() {
  return (
    <section className="fr-month">
      <header>December 2026</header>
      <div className="fr-grid">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <b key={d}>{d}</b>
        ))}
        {Array.from({ length: 35 }, (_, i) => {
          const n = i - 1;
          const note = monthNotes[n];
          const single = note?.who.length === 1 ? note.who[0] : undefined;
          return (
            <div key={i} data-today={n === 11} data-past={n < 11} data-who={single}>
              {n > 0 && n < 32 ? n : null}
              {note ? <i>{note.title}</i> : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Menu() {
  return (
    <section className="fr-menu">
      <h2>What's for dinner</h2>
      {days.map((d, i) => (
        <p key={d.dow} data-today={i === 0}>
          <span>{d.short}</span>
          <b>{d.meal.name}</b>
          <span>{d.meal.cook ? personById[d.meal.cook].name : "out"}</span>
        </p>
      ))}
    </section>
  );
}

function Tonight() {
  return (
    <section className="fr-tonight">
      <h2>Today</h2>
      {upcoming.map((e) => (
        <p key={e.title}>
          <span>{clock(e.start)}</span>
          <b>{e.title}</b>
          <Who ids={e.who} />
        </p>
      ))}
    </section>
  );
}

function Stickies() {
  return people.map((p) => (
    <section key={p.id} className="fr-sticky" data-who={p.id}>
      <h2>{p.name}</h2>
      <TodoList who={p.id} />
    </section>
  ));
}

export function FridgeWall() {
  return (
    <div className="proto p-fr" data-view="wall">
      <div className="fr-handle" />
      <div className="fr-left">
        <Magnets word="SKIPPY" />
        <div className="fr-stickies">
          <Stickies />
        </div>
      </div>
      <div className="fr-mid">
        <Month />
        <div className="fr-pair">
          <Tonight />
          <Menu />
        </div>
      </div>
      <section className="fr-pad">
        <h2>Groceries</h2>
        <GroceryList />
        <p>+ write something</p>
      </section>
    </div>
  );
}

export function FridgePhone() {
  return (
    <div className="proto p-fr fr-phone" data-view="phone">
      <div className="fr-ptop">
        <div className="fr-tear">
          <span>December</span>
          <b>11</b>
          <span>Friday</span>
        </div>
        <Tonight />
      </div>
      <div className="fr-stickies">
        <Stickies />
      </div>
      <section className="fr-pad">
        <h2>Groceries</h2>
        <GroceryList />
      </section>
      <Menu />
      <Month />
    </div>
  );
}
