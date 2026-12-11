import type { ReactNode } from "react";
import {
  clock,
  days,
  nowLabel,
  people,
  personById,
  type PersonId,
  upcoming,
  whoLabel,
} from "./data";
import { GroceryList, TodoList, Who } from "./kit";

/** One piece of furniture per bedroom, drawn to stand on the floor line at y=100. */
const furniture: Record<PersonId, ReactNode> = {
  dana: (
    <>
      <path d="M62 100V22" stroke="#5b3a29" strokeWidth="4" />
      <path d="M48 24l7-20h14l7 20z" fill="#ffe08a" />
      <path d="M4 92V56q0-12 12-12h24q12 0 12 12v36z" fill="#c2410c" />
      <path d="M0 64h10v22h36V64h10v30H0z" fill="#ea580c" />
      <path d="M6 94v6m44-6v6" stroke="#5b3a29" strokeWidth="5" />
    </>
  ),
  b: (
    <>
      <path d="M0 62h92v8H0z" fill="#8a5a3b" />
      <path d="M8 70v30m76-30v30" stroke="#5b3a29" strokeWidth="7" />
      <path d="M18 40h40v22H18z" fill="#d62839" />
      <path d="M28 40v-9h20v9" fill="none" stroke="#333" strokeWidth="4" />
      <path d="M18 48h40" stroke="#8f1422" strokeWidth="3" />
      <path d="M70 62V30" stroke="#8a5a3b" strokeWidth="5" />
      <path d="M60 22h22v10H60z" fill="#56606b" />
      <path d="M30 86h32v14H30z" fill="#1d4ed8" />
    </>
  ),
  rose: (
    <>
      <path d="M62 100V36m-14 64l14-14 14 14" fill="none" stroke="#3c3c48" strokeWidth="4" />
      <path d="M40 14h46l-5 28H45z" fill="#fff" stroke="#3c3c48" strokeWidth="3" />
      <path d="M50 22h26M50 29h24M51 36h20" stroke="#9aa" strokeWidth="2" />
      <circle cx="18" cy="83" r="17" fill="#fff" stroke="#be185d" strokeWidth="3" />
      <path
        d="M3 78q16 2 28-6M9 97q4-14 2-30M22 99q12-8 13-18"
        fill="none"
        stroke="#be185d"
        strokeWidth="3"
      />
    </>
  ),
  mya: (
    <>
      <path d="M0 60h92v8H0z" fill="#8a5a3b" />
      <path d="M8 68v32m76-32v32" stroke="#5b3a29" strokeWidth="7" />
      <path d="M34 30h44l4 30H30z" fill="#29413b" />
      <path d="M40 36h32l2 18H38z" fill="#b9f5dd" />
      <path d="M2 52h24v8H2z" fill="#f59e0b" />
      <path d="M4 44h20v8H4z" fill="#0f766e" />
      <path d="M2 36h22v8H2z" fill="#e8437e" />
    </>
  ),
};

function Bedroom({ id }: { id: PersonId }) {
  return (
    <section className="dh-room dh-bed" data-who={id}>
      <h2>{personById[id].name}</h2>
      <TodoList who={id} />
      <svg viewBox="0 0 92 100" aria-hidden="true">
        {furniture[id]}
      </svg>
    </section>
  );
}

function Couch() {
  return (
    <svg className="dh-couch" viewBox="0 0 300 100" aria-hidden="true">
      <path d="M22 92V30q0-16 16-16h224q16 0 16 16v62z" fill="#7a2f3b" />
      {people.map((p, i) => (
        <g key={p.id} transform={`translate(${44 + i * 54} 34)`} data-who={p.id}>
          <rect width="50" height="40" rx="10" fill="var(--me)" />
          <text x="25" y="27" textAnchor="middle" fill="#fff" fontSize="21" fontWeight="700">
            {p.initial}
          </text>
        </g>
      ))}
      <path d="M4 60q0-12 14-12t14 12v12h236V60q0-12 14-12t14 12v32H4z" fill="#9c3f4c" />
      <path d="M22 92v8m256-8v8" stroke="#3f2417" strokeWidth="8" />
    </svg>
  );
}

function Tonight() {
  return (
    <div className="dh-tv">
      {upcoming.map((e) => (
        <p key={e.title}>
          <time>{clock(e.start)}</time>
          <b>{e.title}</b>
          <Who ids={e.who} />
        </p>
      ))}
    </div>
  );
}

function Snow({ n, w, h }: { n: number; w: number; h: number }) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: n }, (_, i) => (
    <circle
      key={i}
      cx={(rnd() * w).toFixed(1)}
      cy={(rnd() * h).toFixed(1)}
      r={(1 + rnd() * 2).toFixed(1)}
      fill="#fff"
    />
  ));
}

function Pine({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-5 0h10v-20H-5z" fill="#4a2f22" />
      <path d="M0-150l34 60H18l28 46H24L52-14H-52l28-30h-22l28-46h-16z" fill="#1f5a52" />
      <path d="M0-150l34 60H18q-10-8-18-6z" fill="#eaf6ff" opacity=".85" />
    </g>
  );
}

export function DollhouseWall() {
  return (
    <div className="proto p-dh" data-view="wall">
      <svg
        className="dh-sky"
        viewBox="0 0 1280 720"
        preserveAspectRatio="xMidYMax slice"
        aria-hidden="true"
      >
        <circle cx="1206" cy="76" r="38" fill="#fff3d0" />
        <path d="M0 520q200-120 420-60t460-30 400 50v240H0z" fill="#7d93c9" />
        <Pine x={30} y={690} s={1.7} />
        <Pine x={1256} y={690} s={1.9} />
        <Snow n={110} w={1280} h={660} />
        <path d="M0 676q320-24 640 0t640-4v48H0z" fill="#f3f9ff" />
      </svg>
      <div className="dh-house">
        <div className="dh-chimney" />
        <div className="dh-roof">
          <div className="dh-attic">
            {days.map((d, i) => (
              <div key={d.dow} data-today={i === 0}>
                <b>
                  {i === 0 ? "Today" : d.short} {d.date}
                </b>
                {(i === 0 ? d.events.slice(-2) : d.events.slice(0, 2)).map((e) => (
                  <span key={e.title}>{e.title}</span>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="dh-floor dh-up">
          {people.map((p) => (
            <Bedroom key={p.id} id={p.id} />
          ))}
        </div>
        <div className="dh-floor dh-down">
          <section className="dh-room dh-kitchen">
            <div className="dh-menu">
              <h2>Dinners</h2>
              {days.slice(0, 5).map((d) => (
                <p key={d.dow}>
                  <b>{d.short}</b> {d.meal.name}
                </p>
              ))}
            </div>
            <div className="dh-fridge">
              <h2>Groceries</h2>
              <GroceryList />
            </div>
          </section>
          <section className="dh-hall">
            <div className="dh-clock">{nowLabel}</div>
            <div className="dh-door" />
          </section>
          <section className="dh-room dh-living">
            <Tonight />
            <Couch />
          </section>
        </div>
      </div>
    </div>
  );
}

export function DollhousePhone() {
  return (
    <div className="proto p-dh dh-phone" data-view="phone">
      <svg
        className="dh-psky"
        viewBox="0 0 390 170"
        preserveAspectRatio="xMidYMax slice"
        aria-hidden="true"
      >
        <circle cx="326" cy="50" r="24" fill="#fff3d0" />
        <Snow n={40} w={390} h={170} />
        <path d="M262 40h44v90h-44z" fill="#8f4436" />
        <path d="M257 34h54v13h-54z" fill="#f3f9ff" />
        <path d="M-10 170L112 60h166l122 110z" fill="#f3f9ff" />
        <path d="M-4 178L116 74h158l120 104z" fill="#3a2a4d" />
        <path d="M66 118h258M34 146h322" stroke="#46335c" strokeWidth="5" />
      </svg>
      <div className="dh-pattic">
        <h1>
          Friday <span>{nowLabel}</span>
        </h1>
        <Tonight />
      </div>
      <div className="dh-pweek snap">
        {days.slice(1).map((d) => (
          <div key={d.dow}>
            <b>
              {d.short} {d.date}
            </b>
            {d.events.slice(0, 2).map((e) => (
              <span key={e.title}>{e.title}</span>
            ))}
            <em>{whoLabel(d.events[0]!.who)}</em>
          </div>
        ))}
      </div>
      {people.map((p) => (
        <Bedroom key={p.id} id={p.id} />
      ))}
      <section className="dh-room dh-kitchen">
        <div className="dh-menu">
          <h2>Dinners</h2>
          {days.map((d) => (
            <p key={d.dow}>
              <b>{d.short}</b> {d.meal.name}
            </p>
          ))}
        </div>
        <div className="dh-fridge">
          <h2>Groceries</h2>
          <GroceryList />
        </div>
      </section>
      <section className="dh-room dh-living">
        <p className="dh-movie">Movie night at 7:30</p>
        <Couch />
      </section>
    </div>
  );
}
