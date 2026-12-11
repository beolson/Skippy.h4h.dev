import type { ReactNode } from "react";
import { type PersonId, groceryItems, personById, todos } from "./data";

/** A tappable row. Native checkbox, so it can be tried out without any app logic. */
export function Check({
  children,
  done,
  trailing,
}: {
  children: ReactNode;
  done?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <label className="ck">
      <input type="checkbox" defaultChecked={done} />
      <span className="ck-box" aria-hidden="true" />
      <span className="ck-text">{children}</span>
      {trailing ? <span className="ck-trail">{trailing}</span> : null}
    </label>
  );
}

export function TodoList({ who }: { who: PersonId }) {
  return (
    <div className="ck-list">
      {todos[who].map((t) => (
        <Check key={t.text} done={t.done}>
          {t.text}
        </Check>
      ))}
    </div>
  );
}

export function GroceryList({ limit, skip = 0 }: { limit?: number; skip?: number }) {
  return (
    <div className="ck-list">
      {groceryItems.slice(skip, limit === undefined ? undefined : skip + limit).map((i) => (
        <Check key={i.name} done={i.got} trailing={i.qty}>
          {i.name}
        </Check>
      ))}
    </div>
  );
}

/** Initial in the person's colour. Colour never carries identity alone. */
export function Who({ ids }: { ids: PersonId[] }) {
  return (
    <span className="who-set">
      {ids.map((id) => (
        <i key={id} className="who" data-who={id} title={personById[id].name}>
          {personById[id].initial}
        </i>
      ))}
    </span>
  );
}

/** Scales a fixed design size to fill whatever box it is given. Pure CSS, see base.css. */
export function Fit({ as, children }: { as: "wall" | "phone"; children: ReactNode }) {
  return (
    <div className="fit">
      <div className={`fit-stage fit-${as}`}>{children}</div>
    </div>
  );
}
