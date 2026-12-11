import type { ReactNode } from "react";
import { days, groceryItems, nowLabel, people, type PersonId, personById, todos } from "./data";

function P({ id, children }: { id: PersonId; children?: ReactNode }) {
  return (
    <b className="en-name" data-who={id}>
      {children ?? personById[id].name}
    </b>
  );
}

/** A phrase inside a sentence. Tap it to cross it out. */
function Cross({ text, done }: { text: string; done?: boolean }) {
  return (
    <label className="en-x">
      <input type="checkbox" defaultChecked={done} />
      <span>{text}</span>
    </label>
  );
}

const verbs: Record<PersonId, string[]> = {
  dana: ["sign the field trip form", "call Grandma", "order teacher gifts"],
  b: ["take out the recycling", "fix the porch light", "buy a tree stand"],
  rose: ["do a science worksheet", "practice clarinet", "pack for volleyball"],
  mya: ["finish the college essay", "put gas in the car", "unload the dishwasher"],
};

function ToDoSentence({ id }: { id: PersonId }) {
  const [a, b, c] = verbs[id];
  const done = todos[id].map((t) => t.done);
  return (
    <p>
      <P id={id} /> needs to <Cross text={a!} done={done[0]} />, <Cross text={b!} done={done[1]} />{" "}
      and <Cross text={c!} done={done[2]} />.
    </p>
  );
}

function Shopping() {
  return (
    <p>
      We need{" "}
      {groceryItems.map((g, i) => (
        <span key={g.name}>
          {i === groceryItems.length - 1 ? "and " : ""}
          <Cross
            text={`${g.qty && !g.qty.includes("gal") ? `${g.qty} ` : ""}${g.name.toLowerCase()}`}
            done={g.got}
          />
          {i < groceryItems.length - 1 ? ", " : "."}
        </span>
      ))}
    </p>
  );
}

function Story() {
  return (
    <>
      <p>
        <P id="rose" /> has volleyball at 4, and <P id="b" /> is picking her up at 5:30.{" "}
        <P id="mya" /> is at the bakery until 6.
      </p>
      <p>
        Then it's <mark>tacos at 6:30</mark> and a movie, all four of you.
      </p>
    </>
  );
}

export function EnglishWall() {
  return (
    <div className="proto p-en" data-view="wall">
      <header>
        <span>Friday, December 11</span>
        <span>{nowLabel}</span>
      </header>
      <div className="en-story">
        <Story />
      </div>
      <div className="en-lower">
        <div className="en-todo">
          {people.map((p) => (
            <ToDoSentence key={p.id} id={p.id} />
          ))}
        </div>
        <div className="en-shop">
          <Shopping />
        </div>
      </div>
      <footer>
        {days.slice(1).map((d) => (
          <p key={d.dow}>
            <b>{d.dow}</b>
            {d.events.at(-1)!.title}, then {d.meal.name.toLowerCase()}
          </p>
        ))}
      </footer>
    </div>
  );
}

export function EnglishPhone() {
  return (
    <div className="proto p-en en-phone" data-view="phone">
      <header>
        <span>Friday</span>
        <span>{nowLabel}</span>
      </header>
      <div className="en-story">
        <Story />
      </div>
      <div className="en-todo">
        {people.map((p) => (
          <ToDoSentence key={p.id} id={p.id} />
        ))}
      </div>
      <div className="en-shop">
        <Shopping />
      </div>
      <footer>
        {days.slice(1).map((d) => (
          <p key={d.dow}>
            <b>{d.dow}</b> {d.events.at(-1)!.title}, then {d.meal.name.toLowerCase()}
          </p>
        ))}
      </footer>
    </div>
  );
}
