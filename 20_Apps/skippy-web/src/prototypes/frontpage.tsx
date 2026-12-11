import { useId } from "react";
import { ampm, clock, days, people, personById, today, upcoming, whoLabel } from "./data";
import { GroceryList, TodoList } from "./kit";

/** The lead picture: black line work over one spot colour, printed in dots. */
function Engraving() {
  const id = useId();
  return (
    <svg className="fp-art" viewBox="0 0 300 150" role="img" aria-label="A taco">
      <defs>
        <pattern
          id={`${id}a`}
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <circle cx="2.5" cy="2.5" r="1.55" className="fp-dot" />
        </pattern>
        <pattern
          id={`${id}b`}
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="5" height="5" className="fp-dot" />
          <circle cx="2.5" cy="2.5" r="1.1" className="fp-hole" />
        </pattern>
      </defs>
      <g className="fp-ink">
        <path d="M78 132C78 62 122 18 178 18s96 44 98 114z" fill={`url(#${id}b)`} />
        <path
          className="fp-leaf"
          d="M56 104c-4-16 10-20 8-34 14 0 12-18 26-20 2-16 20-10 26-22 12 8 20-8 34-2 10-8 20 2 32 0 8 10 22 4 28 18 14 0 14 14 24 20 0 14 14 16 10 32 8 8 2 18 4 26H60c2-8-6-10-4-18z"
        />
        <circle cx="96" cy="62" r="15" className="fp-red" />
        <circle cx="132" cy="40" r="17" className="fp-red" />
        <circle cx="174" cy="38" r="16" className="fp-red" />
        <path d="M96 62l-9-9m9 9l11-6m-11 6v12M132 40l-11-8m11 8l12-6m-12 6l-2 14M174 38l-9-9m9 9l11-6" />
        <path className="fp-shell" d="M20 140C20 80 66 42 122 42s102 38 102 98z" />
        <path d="M20 140C20 80 66 42 122 42s102 38 102 98z" fill={`url(#${id}a)`} />
        <path d="M224 140c0-40-20-70-50-86 24 22 34 50 34 86z" fill={`url(#${id}b)`} />
        <path d="M70 92q8-5 14 1M106 66q7-4 12 2M150 84q8-4 13 2M92 122q8-5 14 1M134 112q8-4 13 2M48 124q7-4 12 2" />
        <path d="M2 140H298" />
      </g>
    </svg>
  );
}

function Dek() {
  return (
    <p className="fp-dek">
      B mans the stove while Rose comes home from volleyball. Mya is due from the bakery at six. A
      movie follows.
    </p>
  );
}

function Agenda() {
  return (
    <section>
      <h2>The rest of today</h2>
      {upcoming.map((e) => (
        <p key={e.title} className="fp-ev">
          <b>{e.title}</b>
          <span>
            {ampm(e.start)}. {whoLabel(e.who)}.
          </span>
        </p>
      ))}
    </section>
  );
}

function Market() {
  return (
    <section className="fp-market">
      <h2>Market report</h2>
      <GroceryList />
    </section>
  );
}

function Assignments() {
  return people.map((p) => (
    <section key={p.id} className="fp-job">
      <h3>{p.name}</h3>
      <TodoList who={p.id} />
    </section>
  ));
}

export function FrontpageWall() {
  return (
    <div className="proto p-fp" data-view="wall">
      <header className="fp-mast">
        <span>Friday, December 11, 2026</span>
        <h1>The Daily Skippy</h1>
        <span>Afternoon edition, 3:42</span>
      </header>
      <div className="fp-body">
        <Agenda />
        <article className="fp-lead">
          <p className="fp-head">Tacos at 6:30</p>
          <Dek />
          <Engraving />
        </article>
        <Market />
      </div>
      <div className="fp-jobs">
        <Assignments />
      </div>
      <div className="fp-week">
        {days.slice(1).map((d) => (
          <p key={d.dow}>
            <b>{d.dow}</b>
            <span>{d.events.at(-1)!.title}</span>
            <span>{d.meal.name}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

export function FrontpagePhone() {
  return (
    <div className="proto p-fp fp-phone" data-view="phone">
      <header className="fp-mast">
        <h1>The Daily Skippy</h1>
        <span>Friday, December 11</span>
        <span>3:42</span>
      </header>
      <article className="fp-lead">
        <Engraving />
        <p className="fp-head">Tacos at 6:30</p>
        <Dek />
      </article>
      <Agenda />
      <h2 className="fp-flag">Assignments</h2>
      <div className="fp-jobs">
        <Assignments />
      </div>
      <Market />
      <section>
        <h2>The week ahead</h2>
        {days.slice(1).map((d) => (
          <p key={d.dow} className="fp-ev">
            <b>{d.dow}</b>
            <span>
              {d.events.map((e) => `${e.title} at ${clock(e.start)}`).join(", ")}. {d.meal.name}
              {d.meal.cook ? `, by ${personById[d.meal.cook].name}` : ""}.
            </span>
          </p>
        ))}
      </section>
      <p className="fp-end">Tonight's menu: {today.meal.note.toLowerCase()}.</p>
    </div>
  );
}
