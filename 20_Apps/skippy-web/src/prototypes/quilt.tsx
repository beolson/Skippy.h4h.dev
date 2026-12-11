import { groceries, monthNotes, people, type PersonId, personById } from "./data";
import { Food } from "./food";
import {
  Block,
  CalendarPage,
  Concept,
  Events,
  FoodPage,
  Groceries,
  Jump,
  TodosPage,
  type View,
  stories,
  useDone,
  useNews,
} from "./news";

const cloth: Record<PersonId, string> = {
  dana: "#c8452f",
  b: "#2c5a86",
  rose: "#d8798f",
  mya: "#5b7f52",
};
const plain = ["#ead9bd", "#e2cfae", "#f1e4cd"];

/** One quilt block: a pattern per family member, all four sewn together when everyone's going. */
function Patch({ n, who }: { n: number; who: PersonId[] }) {
  const back = plain[n % 3]!;
  const [a, b, c, d] = [0, 1, 2, 3].map((i) => cloth[who[i % who.length] ?? "dana"]);
  const kind = who.length === 0 ? "none" : who.length > 1 ? "all" : who[0];
  return (
    <svg className="qu-patch" viewBox="0 0 80 80" preserveAspectRatio="none" aria-hidden="true">
      <rect width="80" height="80" fill={back} />
      {kind === "dana" ? <path d="M40 4L76 40 40 76 4 40z" fill={a} /> : null}
      {kind === "b" ? <path d="M0 0H40V40zM80 0V40H40zM80 80H40V40zM0 80V40H40z" fill={a} /> : null}
      {kind === "rose" ? (
        <g fill={a}>
          <path d="M40 2l8 22 22-14-14 22 22 8-22 8 14 22-22-14-8 22-8-22-22 14 14-22-22-8 22-8-14-22 22 14z" />
        </g>
      ) : null}
      {kind === "mya" ? (
        <path d="M0 0H27V27H53V0H80V27H53V53H80V80H53V53H27V80H0V53H27V27H0z" fill={a} />
      ) : null}
      {kind === "all" ? (
        <g>
          <path d="M0 0H80L40 40z" fill={a} />
          <path d="M80 0V80L40 40z" fill={b} />
          <path d="M80 80H0L40 40z" fill={c} />
          <path d="M0 80V0L40 40z" fill={d} />
          <path d="M40 20L60 40 40 60 20 40z" fill="#f1e4cd" />
        </g>
      ) : null}
      <rect
        x="4"
        y="4"
        width="72"
        height="72"
        fill="none"
        stroke="#fff"
        strokeWidth="1.5"
        strokeDasharray="4 4"
        opacity=".75"
      />
    </svg>
  );
}

function Blanket({ home }: { home?: boolean }) {
  const { day, setDay, go } = useNews();
  return (
    <section className="qu-quilt" aria-label="December">
      {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
        <b key={i}>{d}</b>
      ))}
      {Array.from({ length: 35 }, (_, i) => {
        const n = i - 1;
        if (n < 1 || n > 31) return <span key={i} className="qu-cell" />;
        const idx = n - 11;
        const inWeek = idx >= 0 && idx < 7;
        const note = monthNotes[n];
        const inner = (
          <>
            <Patch n={n} who={note?.who ?? []} />
            <em>{n}</em>
            {note ? <i>{note.title}</i> : null}
          </>
        );
        return inWeek ? (
          <button
            key={i}
            type="button"
            className="qu-cell"
            data-on={home ? idx === 0 : idx === day}
            onClick={() => (home ? go("calendar", { day: idx }) : setDay(idx))}
          >
            {inner}
          </button>
        ) : (
          <span key={i} className="qu-cell" data-past={n < 11}>
            {inner}
          </span>
        );
      })}
    </section>
  );
}

function Square({ who }: { who: PersonId }) {
  const done = useDone()(who);
  return (
    <div className="qu-square" aria-label={`${done} of 3 sewn`}>
      {[0, 1, 2].map((i) => (
        <span key={i} data-done={i < done}>
          <Patch n={i} who={i < done ? [who] : []} />
        </span>
      ))}
    </div>
  );
}

function Home() {
  const { toBuy } = useNews();
  return (
    <div className="home">
      <Blanket home />
      <Jump to="food" className="qu-dinner">
        <Food day={0} />
        <b>{stories[0]!.head}</b>
      </Jump>
      <Block to="calendar" title="Friday" className="qu-today">
        <Events day={0} rest />
      </Block>
      <div className="qu-people">
        {people.map((p) => (
          <Jump key={p.id} to="todos" who={p.id} className="qu-who">
            <b>{personById[p.id].name}</b>
            <Square who={p.id} />
          </Jump>
        ))}
      </div>
      <Block to="food" title="Basket" note={`${toBuy} to buy →`} className="qu-basket">
        <Groceries limit={groceries[0]!.items.length} />
      </Block>
    </div>
  );
}

export function Quilt({ view }: { view: View }) {
  return (
    <Concept
      view={view}
      theme="p-qu"
      labels={["Home", "December", "Kitchen", "Patches"]}
      home={<Home />}
      calendar={<CalendarPage title="December" grid="none" hero={<Blanket />} />}
      food={<FoodPage title="Kitchen" listTitle="Basket" />}
      todos={<TodosPage title="Sewing circle" poster={(who) => <Square who={who} />} />}
    />
  );
}
