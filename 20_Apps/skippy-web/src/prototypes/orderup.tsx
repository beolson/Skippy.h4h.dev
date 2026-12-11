import { clock, days, groceries, nowLabel, people, personById, upcoming, whoLabel } from "./data";
import { Check, TodoList } from "./kit";

function Ticket({ i }: { i: number }) {
  const d = days[i]!;
  return (
    <article className="ou-ticket" data-today={i === 0}>
      <header>
        <span>{i === 0 ? "Tonight" : d.dow}</span>
        <span>{d.date}</span>
      </header>
      <h3>{d.meal.name}</h3>
      <p>{d.meal.note}</p>
      <footer>{d.meal.cook ? `Cook: ${personById[d.meal.cook].name}` : "No cooking"}</footer>
    </article>
  );
}

function LetterBoard() {
  return (
    <section className="ou-board">
      <h2>Today's specials</h2>
      {upcoming.map((e) => (
        <p key={e.title}>
          <span>{e.title}</span>
          <span>{clock(e.start)}</span>
          <small>{whoLabel(e.who)}</small>
        </p>
      ))}
    </section>
  );
}

function Receipt() {
  return (
    <section className="ou-receipt">
      <h2>Groceries</h2>
      {groceries.map((g) => (
        <div key={g.aisle}>
          <h3>{g.aisle}</h3>
          {g.items.map((item) => (
            <Check key={item.name} done={item.got} trailing={item.qty}>
              {item.name}
            </Check>
          ))}
        </div>
      ))}
    </section>
  );
}

function Checks() {
  return people.map((p, i) => (
    <section key={p.id} className="ou-check" data-who={p.id}>
      <header>
        <b>{p.name}</b>
        <span>No. {401 + i}</span>
      </header>
      <TodoList who={p.id} />
    </section>
  ));
}

export function OrderupWall() {
  return (
    <div className="proto p-ou" data-view="wall">
      <div className="ou-rail">
        {days.map((d, i) => (
          <Ticket key={d.dow} i={i} />
        ))}
      </div>
      <div className="ou-sign">
        <b>Skippy's</b>
        <span>Friday, Dec 11</span>
        <span>{nowLabel}</span>
      </div>
      <LetterBoard />
      <div className="ou-checks">
        <Checks />
      </div>
      <Receipt />
      <div className="ou-tiles" />
    </div>
  );
}

export function OrderupPhone() {
  return (
    <div className="proto p-ou ou-phone" data-view="phone">
      <div className="ou-sign">
        <b>Skippy's</b>
        <span>Friday, {nowLabel}</span>
      </div>
      <div className="ou-rail snap">
        {days.map((d, i) => (
          <Ticket key={d.dow} i={i} />
        ))}
      </div>
      <LetterBoard />
      <Receipt />
      <div className="ou-checks">
        <Checks />
      </div>
      <div className="ou-tiles" />
    </div>
  );
}
