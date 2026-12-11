import { clock, days, everyone, now, nowLabel, people, personById, today } from "./data";
import { GroceryList, TodoList } from "./kit";

const START = 14;
const END = 22;
const pct = (h: number) => `${((h - START) / (END - START)) * 100}%`;
const span = (a: number, b: number) => ({
  top: pct(a),
  height: `${((b - a) / (END - START)) * 100}%`,
});
const evening = today.events.filter((e) => e.end > START);
const shared = evening.filter((e) => e.who.length === 4);

export function LanesWall() {
  return (
    <div className="proto p-ln" data-view="wall">
      {people.map((p) => (
        <header key={p.id} className="ln-name" data-who={p.id}>
          {p.name}
        </header>
      ))}
      <header className="ln-clock">
        <b>{nowLabel}</b>
        <span>Friday, Dec 11</span>
      </header>

      <div className="ln-times">
        <div className="ln-now" style={{ top: pct(now) }} />
        {people.map((p) => (
          <div key={p.id} className="ln-lane" data-who={p.id}>
            {evening
              .filter((e) => e.who.length < 4 && e.who.includes(p.id))
              .map((e) => (
                <div key={e.title} className="ln-ev" style={span(e.start, e.end)}>
                  <b>{e.title}</b>
                  {e.end - e.start > 0.5 ? ` ${clock(e.start)} to ${clock(e.end)}` : null}
                </div>
              ))}
          </div>
        ))}
        {[15, 16, 17, 18, 19, 20, 21].map((h) => (
          <span key={h} className="ln-hour" style={{ top: pct(h) }}>
            {h - 12}
          </span>
        ))}
        {shared.map((e) => (
          <div key={e.title} className="ln-shared" style={span(e.start, e.end)}>
            <b>{e.title}</b>
            <span>
              {clock(e.start)} to {clock(e.end)}, everyone
            </span>
          </div>
        ))}
      </div>

      {people.map((p) => (
        <section key={p.id} className="ln-todo" data-who={p.id}>
          <TodoList who={p.id} />
        </section>
      ))}

      <aside className="ln-all">
        <h2>Groceries</h2>
        <GroceryList />
        <h2>Dinners</h2>
        <ul>
          {days.slice(0, 5).map((d) => (
            <li key={d.dow}>
              <span>{d.short}</span> {d.meal.name}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

export function LanesPhone() {
  return (
    <div className="proto p-ln ln-phone" data-view="phone">
      <div className="ln-top">
        <b>{nowLabel}</b>
        <span>Friday, Dec 11</span>
      </div>
      <div className="snap">
        {people.map((p) => {
          const mine = today.events.filter((e) => e.who.includes(p.id) && e.end > now);
          return (
            <section key={p.id} className="ln-card" data-who={p.id}>
              <h1>{p.name}</h1>
              <ul className="ln-list">
                {mine.map((e) => (
                  <li key={e.title} data-shared={e.who.length === everyone.length}>
                    <time>{clock(e.start)}</time>
                    <b>{e.title}</b>
                    {e.who.length === 2 ? (
                      <span>with {personById[e.who.find((w) => w !== p.id)!].name}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
              <h2>To do</h2>
              <TodoList who={p.id} />
              <h2>Tomorrow</h2>
              <ul className="ln-din">
                {days[1]!.events
                  .filter((e) => e.who.includes(p.id))
                  .map((e) => (
                    <li key={e.title}>
                      <span>{clock(e.start)}</span> {e.title}
                    </li>
                  ))}
              </ul>
            </section>
          );
        })}
        <section className="ln-card ln-home">
          <h1>All of us</h1>
          <h2>Groceries</h2>
          <GroceryList limit={7} />
          <h2>Dinners</h2>
          <ul className="ln-din">
            {days.slice(0, 5).map((d) => (
              <li key={d.dow}>
                <span>{d.short}</span> {d.meal.name}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div className="ln-dots" aria-hidden="true">
        {people.map((p) => (
          <i key={p.id} data-who={p.id}>
            {p.initial}
          </i>
        ))}
        <i>All</i>
      </div>
    </div>
  );
}
