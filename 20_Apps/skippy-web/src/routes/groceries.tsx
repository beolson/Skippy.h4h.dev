import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import type { Member } from "@h4hkit/skippy-account-manager-contract";
import {
  GroceryItem,
  GroceryList,
  ItemDraft,
  type Store,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { createFileRoute } from "@tanstack/react-router";
import { DateTime } from "effect";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Header } from "@/components/header";
import { ItemForm } from "@/components/kitchen/item-form";
import { ItemHistory } from "@/components/kitchen/item-history";
import { SuggestedItems } from "@/components/kitchen/suggested-items";
import { attempt, momentLabel, nameOf, photoUrl, unsaved } from "@/lib/kitchen";
import { useSession } from "@/lib/session";
import { decode, encode, type Outcome } from "@/lib/wire";
import {
  AddItemInput,
  addItem,
  addStaple,
  addStore,
  checkOffItem,
  clearNotFound,
  confirmItems,
  getList,
  markNotFound,
  markWrong,
  removeItem,
  removeStore,
  renameStore,
  uncheckItem,
  UpdateItemInput,
  updateItem,
} from "@/server/kitchen";

type Search = { store?: number; suggest?: boolean };

/** How often the list asks for others' changes: they show within about 5 seconds (FR-19). */
const pollMs = 3000;

export const Route = createFileRoute("/groceries")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search.store === "number" ? { store: search.store } : {}),
    ...(search.suggest === true ? { suggest: true } : {}),
  }),
  loader: async ({ context }) => ({ session: context.session, list: await getList() }),
  component: Groceries,
});

/** A duplicate the member is deciding about: leave it, add another, or change the one there (FR-4). */
type Duplicate = { existing: GroceryItem; draft: ItemDraft };

function Groceries() {
  const data = Route.useLoaderData();
  const session = useSession(data.session);
  const me = session.member!;
  const isManager = me.role === "manager";
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const [list, setList] = useState<GroceryList>(() => decode(GroceryList, data.list));
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [duplicate, setDuplicate] = useState<Duplicate>();
  const [editing, setEditing] = useState<number>();
  const [history, setHistory] = useState<GroceryItem>();
  const [suggesting, setSuggesting] = useState(search.suggest === true);
  const [wrongFor, setWrongFor] = useState<number>();
  const [reason, setReason] = useState("");
  const [version, setVersion] = useState(0);
  // Items others add after this moment are marked as new (FR-19).
  const opened = useRef(Date.now());

  const refresh = useCallback(async () => {
    try {
      setList(decode(GroceryList, await getList()));
      setVersion((v) => v + 1);
    } catch {
      // A missed poll is tried again shortly; a change the member makes reports its own failure.
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [refresh]);

  /** Makes a change; the list shows it only once it is saved (FR-20). */
  const change = async (run: () => Promise<Outcome<unknown>>) => {
    setBusy(true);
    const message = await attempt(run);
    setError(message);
    if (!message) await refresh();
    setBusy(false);
    return !message;
  };

  const add = async (draft: ItemDraft, mode: "refuse" | "allow" = "refuse") => {
    setBusy(true);
    try {
      const outcome = await addItem({ data: encode(AddItemInput, { draft, duplicate: mode }) });
      if (outcome.ok) {
        setError(undefined);
        setDuplicate(undefined);
        await refresh();
        return true;
      }
      if (outcome.tag === "DuplicateItem" && "existing" in outcome) {
        setError(undefined);
        setDuplicate({ existing: decode(GroceryItem, outcome.existing), draft });
        return false;
      }
      setError(outcome.message);
      return false;
    } catch {
      setError(unsaved);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const update = (id: number, draft: ItemDraft) =>
    change(() => updateItem({ data: encode(UpdateItemInput, { id, draft }) })).then((done) => {
      if (done) {
        setEditing(undefined);
        setDuplicate(undefined);
      }
      return done;
    });

  const mayChange = (item: GroceryItem) => isManager || item.addedBy === me.id;
  const store = list.stores.find((each) => each.id === search.store);
  const toGet = useMemo(() => {
    const items = list.items.filter((item) => item.state === "to_get");
    // At a store, its items come first; the rest follow, showing their stores (FR-15).
    return store
      ? [
          ...items.filter((item) => item.storeIds.includes(store.id)),
          ...items.filter((item) => !item.storeIds.includes(store.id)),
        ]
      : items;
  }, [list, store]);
  const inCart = list.items.filter((item) => item.state === "in_cart");

  return (
    <div className="min-h-svh">
      <Header member={me} />
      <main className="mx-auto grid max-w-3xl gap-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold">Grocery list</h1>
          <label className="ml-auto flex items-center gap-2 text-sm">
            Shopping at
            <select
              className="h-8 rounded-md border bg-background px-2"
              value={store?.id ?? ""}
              onChange={(e) =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    store: e.target.value ? Number(e.target.value) : undefined,
                  }),
                })
              }
            >
              <option value="">Any store</option>
              {list.stores.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.name}
                </option>
              ))}
            </select>
          </label>
          <Button variant="outline" onClick={() => setSuggesting(!suggesting)}>
            Suggest items
          </Button>
        </div>

        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
            {error}
          </p>
        )}

        <ItemForm
          stores={list.stores}
          submitLabel="Add"
          busy={busy}
          onSubmit={(draft) => add(draft)}
        />

        {duplicate && (
          <section
            role="alertdialog"
            aria-label="Already on the list"
            className="grid gap-2 rounded-lg border border-primary p-3 text-sm"
          >
            <p>
              <span className="font-medium">{duplicate.existing.name}</span> is already on the list
              {duplicate.existing.quantity && <> ({duplicate.existing.quantity})</>}, added by{" "}
              {nameOf(session.members, duplicate.existing.addedBy)}.
            </p>
            {editing === duplicate.existing.id ? (
              <ItemForm
                item={duplicate.existing}
                stores={list.stores}
                submitLabel="Save"
                busy={busy}
                onSubmit={(draft) => update(duplicate.existing.id, draft)}
                onCancel={() => setEditing(undefined)}
              />
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setDuplicate(undefined)}>
                  Leave it
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void add(duplicate.draft, "allow")}
                >
                  Add a second one
                </Button>
                {mayChange(duplicate.existing) && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEditing(duplicate.existing.id)}
                  >
                    Change it
                  </Button>
                )}
              </div>
            )}
          </section>
        )}

        {suggesting && (
          <SuggestedItems
            version={version}
            onClose={() => setSuggesting(false)}
            onAddStaple={async (id) => {
              await change(() => addStaple({ data: { id } }));
            }}
            onAddIngredient={async (name, quantity) => {
              await add(
                new ItemDraft({ name, storeIds: [], ...(quantity.trim() ? { quantity } : {}) }),
              );
            }}
          />
        )}

        <section aria-label="To get" className="grid gap-2">
          <h2 className="font-semibold">To get</h2>
          {toGet.length === 0 && inCart.length === 0 && (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              The list is empty. Add what the household needs above, or{" "}
              <Button variant="link" size="sm" className="px-0" onClick={() => setSuggesting(true)}>
                see suggested items
              </Button>
              .
            </div>
          )}
          {toGet.length === 0 && inCart.length > 0 && (
            <p className="text-sm text-muted-foreground">Everything is in the cart.</p>
          )}
          <ul className="grid gap-2">
            {toGet.map((item) =>
              editing === item.id && duplicate?.existing.id !== item.id ? (
                <li key={item.id} className="rounded-lg border p-2">
                  <ItemForm
                    item={item}
                    stores={list.stores}
                    submitLabel="Save"
                    busy={busy}
                    onSubmit={(draft) => update(item.id, draft)}
                    onCancel={() => setEditing(undefined)}
                  />
                </li>
              ) : (
                <ItemRow
                  key={item.id}
                  item={item}
                  stores={list.stores}
                  members={session.members}
                  isNew={
                    item.addedBy !== me.id && DateTime.toEpochMillis(item.addedAt) > opened.current
                  }
                  dimmed={store !== undefined && !item.storeIds.includes(store.id)}
                >
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => change(() => checkOffItem({ data: { id: item.id } }))}
                    aria-label={`Check off ${item.name}`}
                  >
                    Got it
                  </Button>
                  {item.notFoundAt ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => change(() => clearNotFound({ data: { id: item.id } }))}
                    >
                      Clear couldn't find
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        change(() =>
                          markNotFound({
                            data: { id: item.id, ...(store ? { storeId: store.id } : {}) },
                          }),
                        )
                      }
                    >
                      Couldn't find
                    </Button>
                  )}
                  {mayChange(item) && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(item.id)}>
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => change(() => removeItem({ data: { id: item.id } }))}
                      >
                        Remove
                      </Button>
                    </>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setHistory(item)}>
                    History
                  </Button>
                </ItemRow>
              ),
            )}
          </ul>
        </section>

        {inCart.length > 0 && (
          <section aria-label="Check these" className="grid gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-semibold">Check these</h2>
              <span className="text-sm text-muted-foreground">
                In the cart: confirm they're right once home.
              </span>
              <Button
                className="ml-auto"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  change(() => confirmItems({ data: { ids: inCart.map((item) => item.id) } }))
                }
              >
                All right
              </Button>
            </div>
            <ul className="grid gap-2">
              {inCart.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  stores={list.stores}
                  members={session.members}
                  isNew={false}
                  dimmed={false}
                >
                  {wrongFor === item.id ? (
                    <form
                      className="flex flex-wrap items-center gap-1"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (await change(() => markWrong({ data: { id: item.id, reason } }))) {
                          setWrongFor(undefined);
                          setReason("");
                        }
                      }}
                    >
                      <Input
                        aria-label={`What was wrong with ${item.name}`}
                        className="h-7 w-48"
                        placeholder="What was wrong?"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                      <Button size="sm" type="submit" disabled={busy || reason.trim() === ""}>
                        Mark wrong
                      </Button>
                      <Button
                        size="sm"
                        type="button"
                        variant="ghost"
                        onClick={() => setWrongFor(undefined)}
                      >
                        Cancel
                      </Button>
                    </form>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => change(() => confirmItems({ data: { ids: [item.id] } }))}
                        aria-label={`${item.name} is right`}
                      >
                        Right
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setWrongFor(item.id)}
                        aria-label={`${item.name} is wrong`}
                      >
                        Wrong
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => change(() => uncheckItem({ data: { id: item.id } }))}
                      >
                        Undo
                      </Button>
                    </>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setHistory(item)}>
                    History
                  </Button>
                </ItemRow>
              ))}
            </ul>
          </section>
        )}

        {isManager && <ManageStores stores={list.stores} busy={busy} change={change} />}
      </main>
      {history && (
        <ItemHistory
          itemId={history.id}
          name={history.name}
          members={session.members}
          onClose={() => setHistory(undefined)}
        />
      )}
    </div>
  );
}

/** One item: its details, marks and who added it, with the actions for where it is. */
function ItemRow({
  item,
  stores,
  members,
  isNew,
  dimmed,
  children,
}: {
  item: GroceryItem;
  stores: ReadonlyArray<Store>;
  members: ReadonlyArray<Member>;
  isNew: boolean;
  dimmed: boolean;
  children: React.ReactNode;
}) {
  const storeName = (id: number | undefined) => stores.find((each) => each.id === id)?.name;
  const tags = item.storeIds.flatMap((id) => storeName(id) ?? []);
  return (
    <li
      aria-label={item.name}
      className={`grid gap-1 rounded-lg border p-2 ${dimmed ? "opacity-70" : ""}`}
    >
      <div className="flex items-start gap-2">
        {item.photoId !== undefined && (
          <a href={photoUrl(item.photoId)} target="_blank" rel="noreferrer">
            <img
              src={photoUrl(item.photoId)}
              alt={`Photo of ${item.name}`}
              className="size-14 rounded object-cover"
            />
          </a>
        )}
        <div className="grid flex-1 gap-0.5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{item.name}</span>
            {item.quantity && <span>{item.quantity}</span>}
            {isNew && (
              <span className="rounded bg-primary px-1.5 text-xs text-primary-foreground">New</span>
            )}
            {tags.map((tag) => (
              <span key={tag} className="rounded bg-muted px-1.5 text-xs">
                {tag}
              </span>
            ))}
          </div>
          {item.note && <div className="text-muted-foreground">{item.note}</div>}
          {item.wrongReason && (
            <div className="text-destructive">Wrong one last time: {item.wrongReason}</div>
          )}
          {item.notFoundAt && (
            <div className="text-amber-700 dark:text-amber-400">
              Couldn't find{" "}
              {storeName(item.notFoundStoreId) ? `at ${storeName(item.notFoundStoreId)} ` : ""}on{" "}
              {momentLabel(item.notFoundAt)}
            </div>
          )}
          <div className="text-xs text-muted-foreground">
            Added by {nameOf(members, item.addedBy)}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-1">{children}</div>
    </li>
  );
}

/** The stores, for managers: add, rename and remove (FR-14). */
function ManageStores({
  stores,
  busy,
  change,
}: {
  stores: ReadonlyArray<Store>;
  busy: boolean;
  change: (run: () => Promise<Outcome<unknown>>) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  const [names, setNames] = useState<Record<number, string>>({});
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-semibold">Stores</summary>
      <div className="mt-2 grid gap-2">
        {stores.length === 0 && <p className="text-sm text-muted-foreground">No stores yet.</p>}
        {stores.map((store) => (
          <form
            key={store.id}
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void change(() =>
                renameStore({ data: { id: store.id, name: names[store.id] ?? store.name } }),
              );
            }}
          >
            <Input
              aria-label={`Name of ${store.name}`}
              value={names[store.id] ?? store.name}
              onChange={(e) => setNames({ ...names, [store.id]: e.target.value })}
            />
            <Button size="sm" variant="outline" type="submit" disabled={busy}>
              Rename
            </Button>
            <Button
              size="sm"
              variant="destructive"
              type="button"
              disabled={busy}
              onClick={() => change(() => removeStore({ data: { id: store.id } }))}
            >
              Remove
            </Button>
          </form>
        ))}
        <form
          className="flex items-center gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await change(() => addStore({ data: { name } }))) setName("");
          }}
        >
          <Input
            aria-label="New store"
            placeholder="New store"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button size="sm" type="submit" disabled={busy || name.trim() === ""}>
            Add store
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          Removing a store takes its tag off items; the items stay on the list.
        </p>
      </div>
    </details>
  );
}
