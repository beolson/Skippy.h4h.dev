import { people, type PersonId, personById } from "./data";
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

const colors: Record<PersonId, string> = {
  dana: "#e0392b",
  b: "#1d4fa3",
  rose: "#f2b81c",
  mya: "#17181a",
};

function Shape({ who, r }: { who: PersonId; r: number }) {
  const fill = colors[who];
  if (who === "dana") return <circle r={r} fill={fill} />;
  if (who === "b")
    return (
      <path
        d={`M0 ${-r}C${r * 1.3} ${-r * 0.6} ${r * 1.1} ${r * 0.9} 0 ${r * 1.1}C${-r * 1.1} ${r * 0.9} ${-r * 1.3} ${-r * 0.6} 0 ${-r}z`}
        fill={fill}
      />
    );
  if (who === "rose")
    return (
      <path
        d={`M0 ${-r}Q${r * 0.9} 0 ${r} ${r * 0.8}Q0 ${r * 1.15} ${-r} ${r * 0.8}Q${-r * 0.9} 0 0 ${-r}z`}
        fill={fill}
      />
    );
  return (
    <path d={`M${-r} ${-r * 0.5}H${r}A${r} ${r * 1.35} 0 0 1 ${-r} ${-r * 0.5}z`} fill={fill} />
  );
}

function Arm({ pair, span }: { pair: [PersonId, PersonId]; span: number }) {
  const { left, go } = useNews();
  const tilt = (left(pair[1]) - left(pair[0])) * 6;
  return (
    <g className="ba-arm" style={{ rotate: `${tilt}deg` }}>
      <path
        d={`M${-span} 8Q0 -14 ${span} 8`}
        fill="none"
        stroke="#17181a"
        strokeWidth="4"
        strokeLinecap="round"
      />
      {pair.map((who, i) => {
        const r = 46 + left(who) * 14;
        const drop = i ? 92 : 62;
        return (
          <g key={who} transform={`translate(${i ? span : -span} 8)`}>
            <g style={{ rotate: `${-tilt}deg` }} className="ba-arm">
              <path d={`M0 0V${drop}`} stroke="#17181a" strokeWidth="2.5" />
              <g
                transform={`translate(0 ${drop + (who === "mya" ? r * 0.5 : r)})`}
                className="ba-shape"
                onClick={() => go("todos", { who })}
              >
                <Shape who={who} r={r} />
                <text
                  y="2"
                  textAnchor="middle"
                  fontSize="27"
                  fill={who === "rose" ? "#17181a" : "#fff"}
                >
                  {personById[who].name}
                </text>
                <text
                  y="28"
                  textAnchor="middle"
                  fontSize="19"
                  fill={who === "rose" ? "#17181a" : "#fff"}
                >
                  {left(who)} left
                </text>
              </g>
            </g>
          </g>
        );
      })}
    </g>
  );
}

function Mobile() {
  const { left } = useNews();
  const tilt = (left("rose") + left("mya") - left("dana") - left("b")) * 3;
  return (
    <svg
      className="ba-mobile"
      viewBox="0 0 800 640"
      aria-label="Each shape shrinks as that person's list gets done"
    >
      <path d="M400 0V70" stroke="#17181a" strokeWidth="3" />
      <g transform="translate(400 70)">
        <g className="ba-arm" style={{ rotate: `${tilt}deg` }}>
          <path
            d="M-230 14Q0-40 230 14"
            fill="none"
            stroke="#17181a"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <g transform="translate(-230 14)">
            <g className="ba-arm" style={{ rotate: `${-tilt}deg` }}>
              <path d="M0 0V80" stroke="#17181a" strokeWidth="3" />
              <g transform="translate(0 80)">
                <Arm pair={["dana", "b"]} span={104} />
              </g>
            </g>
          </g>
          <g transform="translate(230 14)">
            <g className="ba-arm" style={{ rotate: `${-tilt}deg` }}>
              <path d="M0 0V190" stroke="#17181a" strokeWidth="3" />
              <g transform="translate(0 190)">
                <Arm pair={["rose", "mya"]} span={92} />
              </g>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}

function Poster({ who }: { who: PersonId }) {
  const r = 70 - useDone()(who) * 16;
  return (
    <svg className="ba-poster" viewBox="-90 -100 180 200" aria-hidden="true">
      <path d="M0-100V0" stroke="#17181a" strokeWidth="2.5" />
      <g transform="translate(0 12)">
        <Shape who={who} r={r} />
      </g>
    </svg>
  );
}

const Disc = ({ day }: { day: number }) => (
  <svg className="ba-disc" viewBox="0 0 60 60" aria-hidden="true">
    <circle cx="30" cy="30" r={6 + hoursOn(day) * 2.6} fill={colors[people[day % 4]!.id]} />
  </svg>
);

function Home() {
  const { toBuy } = useNews();
  return (
    <div className="home">
      <Mobile />
      <Jump to="food" className="ba-dinner">
        <span>Friday</span>
        <b>{stories[0]!.head}</b>
      </Jump>
      <Block to="calendar" title="Still to come" className="ba-today">
        <Events day={0} rest />
      </Block>
      <Block to="food" title="To buy" note={`${toBuy} →`} className="ba-buy">
        <Groceries limit={6} />
      </Block>
    </div>
  );
}

export function Balance({ view }: { view: View }) {
  return (
    <Concept
      view={view}
      theme="p-ba"
      labels={["Balance", "Time", "Table", "Weights"]}
      home={<Home />}
      calendar={<CalendarPage grid="none" title="Time" dayArt={(i) => <Disc day={i} />} />}
      food={<FoodPage title="Table" listTitle="To buy" />}
      todos={<TodosPage title="What's weighing on us" poster={(who) => <Poster who={who} />} />}
    />
  );
}
