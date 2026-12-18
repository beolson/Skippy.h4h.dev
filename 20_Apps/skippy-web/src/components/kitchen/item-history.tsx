import { Button } from "@h4hkit/skippy-ui/components/button";
import type { Member } from "@h4hkit/skippy-account-manager-contract";
import type { ItemChange } from "@h4hkit/skippy-kitchen-manager-contract";
import { useEffect, useState } from "react";
import { momentLabel, nameOf, unsaved } from "@/lib/kitchen";
import { decode } from "@/lib/wire";
import { getItemHistory, HistoryView } from "@/server/kitchen";

const said: Record<ItemChange["kind"], string> = {
  added: "added it",
  edited: "changed it",
  "checked-off": "checked it off",
  unchecked: "put it back to get",
  "not-found": "couldn't find it",
  found: "cleared couldn't find",
  wrong: "marked it the wrong one",
  confirmed: "confirmed it was right",
  removed: "removed it",
};

const fieldNames = {
  name: "name",
  quantity: "quantity",
  note: "note",
  photo: "photo",
  stores: "stores",
} as const;

/** An item's history: each change, who made it and when, newest first (FR-41). */
export function ItemHistory({
  itemId,
  name,
  members,
  onClose,
}: {
  itemId: number;
  name: string;
  members: ReadonlyArray<Member>;
  onClose: () => void;
}) {
  const [changes, setChanges] = useState<ReadonlyArray<ItemChange>>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let replaced = false;
    getItemHistory({ data: { id: itemId } })
      .then((outcome) => {
        if (replaced) return;
        if (!outcome.ok) return setError(outcome.message);
        setChanges(decode(HistoryView, outcome.value));
      })
      .catch(() => !replaced && setError(unsaved.replace("wasn't saved", "couldn't be loaded")));
    return () => {
      replaced = true;
    };
  }, [itemId]);

  return (
    <aside
      className="fixed inset-y-0 right-0 z-10 flex w-full max-w-md flex-col gap-4 overflow-y-auto border-l bg-background p-5 shadow-xl"
      aria-label={`History of ${name}`}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">History of {name}</h2>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!changes && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      <ol className="grid gap-2 text-sm">
        {changes?.map((change) => (
          <li key={change.version} className="rounded-md border p-2">
            <div>
              <span className="font-medium">{nameOf(members, change.by)}</span> {said[change.kind]}
              {change.detail &&
                (change.kind === "not-found" ? ` at ${change.detail}` : `: ${change.detail}`)}
            </div>
            {change.fields.map((field) => (
              <div key={field.field} className="text-muted-foreground">
                {fieldNames[field.field]}:{" "}
                {field.field === "photo"
                  ? field.after
                    ? "new photo"
                    : "photo removed"
                  : `${field.before ?? "—"} → ${field.after ?? "—"}`}
              </div>
            ))}
            <div className="text-xs text-muted-foreground">{momentLabel(change.at)}</div>
          </li>
        ))}
      </ol>
    </aside>
  );
}
