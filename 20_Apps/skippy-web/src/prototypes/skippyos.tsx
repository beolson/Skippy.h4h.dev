import { days, nowLabel, people, type PersonId, personById } from "./data";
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
  hoursOn,
  stories,
  useDone,
  useNews,
} from "./news";

function Progress({ who }: { who: PersonId }) {
  const done = useDone()(who);
  return (
    <span className="os-prog" data-who={who} aria-label={`${done} of 3 done`}>
      {Array.from({ length: 12 }, (_, i) => (
        <i key={i} data-lit={i < done * 4} />
      ))}
    </span>
  );
}

/** Pixel faces that cheer up as the list gets done. */
function Face({ who }: { who: PersonId }) {
  const done = useDone()(who);
  return (
    <svg
      className="os-face"
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      data-who={who}
      aria-hidden="true"
    >
      <path d="M4 1h8v1h2v2h1v8h-1v2h-2v1H4v-1H2v-2H1V4h1V2h2z" fill="#000" />
      <path d="M4 2h8v1h1v1h1v8h-1v1h-1v1H4v-1H3v-1H2V4h1V3h1z" fill="var(--me)" />
      <path d="M5 5h2v3H5zM9 5h2v3H9z" fill="#000" />
      {done === 3 ? (
        <path d="M4 9h1v1h6V9h1v2h-1v1H5v-1H4z" fill="#000" />
      ) : done > 0 ? (
        <path d="M5 10h6v1H5z" fill="#000" />
      ) : (
        <path d="M5 11h1v-1h4v1h1v1h-1v-1H6v1H5z" fill="#000" />
      )}
    </svg>
  );
}

const Battery = ({ day }: { day: number }) => (
  <span className="os-bat" aria-hidden="true">
    {Array.from({ length: 8 }, (_, i) => (
      <i key={i} data-lit={i < hoursOn(day)} />
    ))}
  </span>
);

function Home() {
  const { toBuy, left } = useNews();
  return (
    <div className="home">
      <Block to="food" title="tacos.exe" note="×" className="os-taco">
        <Food day={0} />
        <h1>{stories[0]!.head}</h1>
        <p>{stories[0]!.dek}</p>
        <Jump to="food" className="os-btn">
          Open dinner
        </Jump>
      </Block>
      <Block to="calendar" title="today.txt" note="×" className="os-today">
        <Events day={0} rest />
      </Block>
      <Block to="todos" title={`Family monitor (${left()} left)`} note="×" className="os-fam">
        {people.map((p) => (
          <Jump key={p.id} to="todos" who={p.id} className="os-person">
            <Face who={p.id} />
            <b>{personById[p.id].name}</b>
            <Progress who={p.id} />
          </Jump>
        ))}
      </Block>
      <Block to="food" title={`Shopping (${toBuy})`} note="×" className="os-shop">
        <Groceries limit={6} />
      </Block>
      <div className="os-bar">
        <strong>SkippyOS</strong>
        <div>
          {days.slice(1).map((d, i) => (
            <Jump key={d.dow} to="calendar" day={i + 1} className="os-task">
              {d.short} {d.date}
            </Jump>
          ))}
        </div>
        <time>{nowLabel} PM</time>
      </div>
    </div>
  );
}

export function Skippyos({ view }: { view: View }) {
  return (
    <Concept
      view={view}
      theme="p-os"
      labels={["My family", "Calendar", "Kitchen", "Chores"]}
      home={<Home />}
      calendar={<CalendarPage title="Calendar" dayArt={(i) => <Battery day={i} />} />}
      food={<FoodPage title="Kitchen" listTitle="Shopping list" />}
      todos={
        <TodosPage
          title="Chores"
          poster={(who) => (
            <>
              <Face who={who} />
              <Progress who={who} />
            </>
          )}
        />
      }
    />
  );
}
