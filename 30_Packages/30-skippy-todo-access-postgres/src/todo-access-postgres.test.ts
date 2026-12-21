/** Needs `DB_URI` (for example from a running `just dev`); skipped without it. */
import { fileURLToPath } from "node:url";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import { StorageUtility, type StoredObject } from "@h4hkit/skippy-storage-utility-contract";
import {
  EntryDraftRecord,
  ListDraftRecord,
  NewTodoRecord,
  PhotoDraftRecord,
  PhotoUploadRecord,
  RepeatRuleRecord,
  SendBackRecord,
  SuggestionDraftRecord,
  TodoAccessLedger,
  TodoAccessLists,
  TodoAccessTodos,
  TodoEditRecord,
  TodoQueryRecord,
} from "@h4hkit/skippy-todo-access-contract";
import { Utility } from "@h4hkit/service-ifx";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { DateTime, Effect, Layer, Option } from "effect";
import { expect, test } from "vite-plus/test";
import {
  TodoAccessLedgerPostgres,
  TodoAccessListsPostgres,
  TodoAccessTodosPostgres,
} from "./index";

/** The bucket, in memory: this package must not depend on a storage implementation. */
const objects = new Map<string, StoredObject>();
const StorageStub = Utility.succeed(StorageUtility, {
  migrate: () => Effect.void,
  put: (key, object) => Effect.sync(() => void objects.set(key, object)),
  get: (key) => Effect.succeed(Option.fromNullishOr(objects.get(key))),
});

const userMigrations = fileURLToPath(
  new URL("../../30-skippy-user-access-postgres/drizzle", import.meta.url),
);

const Todo = Layer.mergeAll(
  TodoAccessTodosPostgres,
  TodoAccessListsPostgres,
  TodoAccessLedgerPostgres,
).pipe(Layer.provide(StorageStub), Layer.provideMerge(DatabaseUtilityPostgres));

const skip = process.env["DB_URI"] === undefined;
const it = test.skipIf(skip);
/** The database outlives a run: every name is made unique to it. */
const run = Math.random().toString(36).slice(2, 8);
const unique = (name: string) => `${run} ${name}`;

const TODAY = "2026-12-21";

const prepare = Effect.gen(function* () {
  const { drizzle: db } = yield* DatabaseUtility;
  yield* migrate(db, { migrationsFolder: userMigrations, migrationsSchema: "user" });
  yield* (yield* TodoAccessTodos).migrate();
  const member = (name: string) =>
    Effect.map(
      db.execute(
        sql`insert into "user".members (display_name, color) values (${unique(name)}, 'teal') returning id`,
      ),
      (result) => Number(result.rows[0]?.id),
    );
  return {
    db,
    todos: yield* TodoAccessTodos,
    lists: yield* TodoAccessLists,
    ledger: yield* TodoAccessLedger,
    ann: yield* member("Ann"),
    ben: yield* member("Ben"),
    cat: yield* member("Cat"),
  };
});

const runTest = <A, E>(
  effect: Effect.Effect<
    A,
    E,
    TodoAccessTodos | TodoAccessLists | TodoAccessLedger | DatabaseUtility
  >,
) => Effect.runPromise(effect.pipe(Effect.provide(Todo)));

const draft = (title: string, more: Partial<ConstructorParameters<typeof NewTodoRecord>[0]> = {}) =>
  new NewTodoRecord({ title: unique(title), hold: "own", photos: [], today: TODAY, ...more });

const edit = (title: string, more: Partial<ConstructorParameters<typeof TodoEditRecord>[0]> = {}) =>
  new TodoEditRecord({ title: unique(title), photos: [], ...more });

const open = new TodoQueryRecord({ states: ["open", "waiting"] });

it("adds, reads and edits a todo, refusing an edit from a stale version (FR-1, FR-8)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, ben } = yield* prepare;
      const photo = new PhotoDraftRecord({
        upload: new PhotoUploadRecord({ contentType: "image/png", bytes: new Uint8Array([1, 2]) }),
      });
      const added = yield* todos.add(
        ben,
        draft("Rake leaves", {
          holderId: ben,
          note: " by the fence ",
          dueOn: "2026-12-24",
          photos: [photo],
        }),
      );
      expect(added).toMatchObject({ version: 1, note: "by the fence", hold: "own", state: "open" });
      expect(added.photoIds).toHaveLength(1);
      const picture = yield* todos.photo(ben, added.photoIds[0] ?? 0);
      expect(Option.getOrThrow(picture).bytes).toEqual(new Uint8Array([1, 2]));

      const changed = yield* todos.update(
        ben,
        added.id,
        1,
        edit("Rake all the leaves", {
          photos: [new PhotoDraftRecord({ photoId: added.photoIds[0] ?? 0 })],
        }),
        "one",
      );
      expect(Option.getOrThrow(changed)).toMatchObject({ version: 2, photoIds: added.photoIds });

      const stale = yield* Effect.flip(todos.update(ben, added.id, 1, edit("Again"), "one"));
      expect(stale).toMatchObject({ _tag: "StaleVersion", current: { version: 2 } });

      const mine = yield* todos.list(ben, new TodoQueryRecord({ holderId: ben, states: ["open"] }));
      expect(mine.map((each) => each.id)).toContain(added.id);
    }),
  ));

it("the first claim wins, and a released todo is up for grabs again (FR-14, FR-15)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, ann, ben, cat } = yield* prepare;
      const posted = yield* todos.add(ann, draft("Wash the car", { hold: "open" }));
      const [first, second] = yield* Effect.all(
        [Effect.result(todos.claim(ben, posted.id)), Effect.result(todos.claim(cat, posted.id))],
        { concurrency: 2 },
      );
      const outcomes = [first, second].map((each) => each._tag);
      expect(outcomes.sort()).toEqual(["Failure", "Success"]);
      const claimed = Option.getOrThrow(yield* todos.get(ann, posted.id));
      expect([ben, cat]).toContain(claimed.holderId);

      const loser = claimed.holderId === ben ? cat : ben;
      expect(yield* Effect.flip(todos.claim(loser, posted.id))).toMatchObject({ _tag: "Taken" });

      const released = Option.getOrThrow(yield* todos.release(claimed.holderId ?? 0, posted.id));
      expect(released.holderId).toBeUndefined();
      const grabs = yield* todos.list(
        ann,
        new TodoQueryRecord({ unclaimed: true, states: ["open"] }),
      );
      expect(grabs.map((each) => each.id)).toContain(posted.id);
    }),
  ));

it("a private list's todos are read only by its owner, and never on the calendar (FR-38, FR-43)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, lists, ben, cat } = yield* prepare;
      const hidden = yield* lists.add(
        ben,
        new ListDraftRecord({ name: unique("Gifts"), private: true }),
      );
      const secret = yield* todos.add(
        ben,
        draft("Buy a gift", { holderId: ben, listId: hidden.id, dueOn: TODAY }),
      );
      expect(Option.isSome(yield* todos.get(ben, secret.id))).toBe(true);
      expect(Option.isNone(yield* todos.get(cat, secret.id))).toBe(true);
      expect(Option.isNone(yield* lists.get(cat, hidden.id))).toBe(true);
      expect((yield* lists.list(cat)).map((each) => each.id)).not.toContain(hidden.id);
      const dated = yield* todos.dated(TODAY, TODAY);
      expect(dated.map((each) => each.id)).not.toContain(secret.id);

      const plain = yield* todos.add(ben, draft("Mow", { holderId: ben, dueOn: TODAY }));
      expect((yield* todos.dated(TODAY, TODAY)).map((each) => each.id)).toContain(plain.id);
    }),
  ));

it("a list goes private only while every todo on it is its creator's own (FR-40, FR-41)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, lists, ann, ben } = yield* prepare;
      const party = yield* lists.add(
        ann,
        new ListDraftRecord({ name: unique("Party"), private: false }),
      );
      const mine = yield* todos.add(ann, draft("Balloons", { holderId: ann, listId: party.id }));
      const theirs = yield* todos.add(
        ann,
        draft("Chairs", { hold: "assigned", holderId: ben, assignedBy: ann, listId: party.id }),
      );
      expect(Option.getOrThrow(yield* lists.get(ann, party.id)).left).toBe(2);
      const refused = yield* Effect.flip(
        lists.update(ann, party.id, new ListDraftRecord({ name: party.name, private: true })),
      );
      expect(refused).toMatchObject({ _tag: "NotAllOwn" });

      yield* todos.remove(ann, theirs.id, 1, "one");
      const made = yield* lists.update(
        ann,
        party.id,
        new ListDraftRecord({ name: party.name, private: true }),
      );
      expect(Option.getOrThrow(made)).toMatchObject({ private: true, left: 1 });

      // Deleting it keeps its todos, on no list.
      expect(yield* lists.remove(ann, party.id, "keep")).toBe(true);
      const kept = Option.getOrThrow(yield* todos.get(ann, mine.id));
      expect(kept.listId).toBeUndefined();
    }),
  ));

it("a reward is credited once on approval, and an approved todo can't be unchecked (FR-5, FR-18)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, ledger, ann, ben } = yield* prepare;
      const chore = yield* todos.add(
        ann,
        draft("Clean garage", {
          hold: "assigned",
          holderId: ben,
          assignedBy: ann,
          rewardCents: 500,
        }),
      );
      const waiting = Option.getOrThrow(yield* todos.checkOff(ben, chore.id, 1, true, TODAY));
      expect(waiting).toMatchObject({ state: "waiting", doneBy: ben });
      expect((yield* todos.waiting()).map((each) => each.id)).toContain(chore.id);

      const before = (yield* ledger.balances([ben]))[0]?.balanceCents ?? 0;
      const [one, two] = yield* Effect.all(
        [
          Effect.result(ledger.approve(ann, chore.id, waiting.version)),
          Effect.result(ledger.approve(ann, chore.id, waiting.version)),
        ],
        { concurrency: 2 },
      );
      expect([one._tag, two._tag]).toContain("Success");
      const after = (yield* ledger.balances([ben]))[0]?.balanceCents ?? 0;
      expect(after - before).toBe(500);

      const approved = Option.getOrThrow(yield* todos.get(ben, chore.id));
      expect(approved).toMatchObject({ state: "done", approved: true });
      const unchecked = Option.getOrThrow(yield* todos.uncheck(ben, chore.id, approved.version));
      expect(unchecked).toMatchObject({ state: "done", version: approved.version });

      const entries = yield* ledger.entries(ben);
      expect(entries[0]).toMatchObject({ kind: "reward", amountCents: 500, todoId: chore.id });

      yield* ledger.record(
        ann,
        new EntryDraftRecord({ memberId: ben, kind: "payment", amountCents: -800, note: "Cash" }),
      );
      expect((yield* ledger.balances([ben]))[0]?.balanceCents).toBe(after - 800);
    }),
  ));

it("a todo sent back is open again with the reason, and a new date when given (FR-19, FR-20)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, ann, ben } = yield* prepare;
      const chore = yield* todos.add(
        ann,
        draft("Dishes", {
          hold: "assigned",
          holderId: ben,
          rewardCents: 100,
          expiresOn: "2026-12-20",
        }),
      );
      const waiting = Option.getOrThrow(yield* todos.checkOff(ben, chore.id, 1, true, TODAY));
      const back = Option.getOrThrow(
        yield* todos.sendBack(
          ann,
          chore.id,
          waiting.version,
          new SendBackRecord({ reason: "Pans too", expiresOn: "2026-12-23" }),
        ),
      );
      expect(back).toMatchObject({
        state: "open",
        sentBackReason: "Pans too",
        expiresOn: "2026-12-23",
      });
      expect(back.doneBy).toBeUndefined();
    }),
  ));

it("deleted todos can be restored for 30 days (FR-6)", () =>
  runTest(
    Effect.gen(function* () {
      const { db, todos, ben } = yield* prepare;
      const gone = yield* todos.add(ben, draft("Old chore", { holderId: ben }));
      expect(yield* todos.remove(ben, gone.id, 1, "one")).toBe(true);
      const since = DateTime.makeUnsafe(Date.now() - 60_000);
      expect((yield* todos.deleted(ben, since)).map((each) => each.id)).toContain(gone.id);
      const back = yield* todos.restore(ben, gone.id);
      expect(Option.getOrThrow(back).deleted).toBe(false);

      yield* todos.remove(ben, gone.id, 3, "one");
      yield* db.execute(
        sql`update todo.todos set updated_at = now() - interval '31 days' where root_todo_id = ${gone.id}`,
      );
      expect(Option.isNone(yield* todos.restore(ben, gone.id))).toBe(true);
    }),
  ));

it("repeats appear ahead by their lead days, once, and an open one left behind is missed (FR-27–30)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, ann, ben } = yield* prepare;
      const weekly = yield* todos.add(
        ann,
        draft("Bins out", {
          hold: "assigned",
          holderId: ben,
          assignedBy: ann,
          rewardCents: 200,
          dueOn: "2026-12-07",
          repeat: new RepeatRuleRecord({ kind: "weeks", weekdays: [], every: 1, leadDays: 2 }),
        }),
      );
      expect(weekly).toMatchObject({ occursOn: "2026-12-07", dueOn: "2026-12-07", holderId: ben });
      expect(weekly.repeat).toMatchObject({ kind: "weeks", nextOn: "2026-12-14", leadDays: 2 });
      const repeatId = weekly.repeat?.id ?? 0;
      const ofRepeat = Effect.map(
        todos.list(ben, new TodoQueryRecord({ holderId: ben, states: [] })),
        (all) => all.filter((each) => each.repeat?.id === repeatId),
      );

      // On the 11th, nothing is due to appear yet; on the 12th the 14th's appears, 2 days ahead.
      yield* todos.advance("2026-12-11");
      expect(yield* ofRepeat).toHaveLength(1);
      yield* todos.advance("2026-12-12");
      yield* todos.advance("2026-12-12");
      const both = yield* ofRepeat;
      expect(
        both.map((each) => each.occursOn).toSorted((a, b) => (a ?? "").localeCompare(b ?? "")),
      ).toEqual(["2026-12-07", "2026-12-14"]);
      expect(both.find((each) => each.occursOn === "2026-12-14")).toMatchObject({
        rewardCents: 200,
        state: "open",
      });
      // The 7th was still open after its date when the next appeared: missed.
      expect(both.find((each) => each.occursOn === "2026-12-07")?.state).toBe("missed");
    }),
  ));

it("one waiting for approval isn't missed (FR-30)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, ann, ben } = yield* prepare;
      const first = yield* todos.add(
        ann,
        draft("Feed fish", {
          hold: "assigned",
          holderId: ben,
          rewardCents: 50,
          dueOn: "2026-12-01",
          repeat: new RepeatRuleRecord({ kind: "weeks", weekdays: [], every: 1, leadDays: 0 }),
        }),
      );
      yield* todos.checkOff(ben, first.id, 1, true, "2026-12-01");
      yield* todos.advance("2026-12-08");
      expect(Option.getOrThrow(yield* todos.get(ben, first.id)).state).toBe("waiting");
    }),
  ));

it("one that repeats after done gets its next date only when done, and is never missed (FR-31)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, ben } = yield* prepare;
      const water = yield* todos.add(
        ben,
        draft("Water plants", {
          holderId: ben,
          dueOn: "2026-12-01",
          repeat: new RepeatRuleRecord({ kind: "after_done", weekdays: [], every: 3, leadDays: 0 }),
        }),
      );
      expect(water.repeat?.nextOn).toBeUndefined();
      yield* todos.advance("2026-12-20");
      expect(Option.getOrThrow(yield* todos.get(ben, water.id)).state).toBe("open");
      yield* todos.checkOff(ben, water.id, 1, false, "2026-12-20");
      const done = Option.getOrThrow(yield* todos.get(ben, water.id));
      expect(done.repeat?.nextOn).toBe("2026-12-23");
      expect((yield* todos.advance("2026-12-23")).created).toBeGreaterThanOrEqual(1);
      const all = yield* todos.list(ben, new TodoQueryRecord({ holderId: ben, states: ["open"] }));
      expect(all.find((each) => each.repeat?.id === water.repeat?.id)?.occursOn).toBe("2026-12-23");
    }),
  ));

it("changing 'this and later' changes the later ones, not the past; deleting them ends the repeat (FR-32)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, ben } = yield* prepare;
      const first = yield* todos.add(
        ben,
        draft("Practice", {
          holderId: ben,
          dueOn: "2026-12-01",
          repeat: new RepeatRuleRecord({ kind: "weeks", weekdays: [], every: 1, leadDays: 0 }),
        }),
      );
      yield* todos.checkOff(ben, first.id, 1, false, "2026-12-01");
      yield* todos.advance("2026-12-08");
      const repeatId = first.repeat?.id ?? 0;
      const ofRepeat = Effect.map(
        todos.list(ben, new TodoQueryRecord({ holderId: ben, states: [] })),
        (all) => all.filter((each) => each.repeat?.id === repeatId),
      );
      const second = (yield* ofRepeat).find((each) => each.occursOn === "2026-12-08");
      expect(second).toBeDefined();
      yield* todos.update(
        ben,
        second?.id ?? 0,
        second?.version ?? 0,
        edit("Practice piano", { dueOn: "2026-12-08" }),
        "later",
      );
      yield* todos.advance("2026-12-15");
      const after = yield* ofRepeat;
      expect(after.find((each) => each.occursOn === "2026-12-01")?.title).toBe(unique("Practice"));
      expect(after.find((each) => each.occursOn === "2026-12-15")?.title).toBe(
        unique("Practice piano"),
      );

      const third = after.find((each) => each.occursOn === "2026-12-15");
      yield* todos.remove(ben, third?.id ?? 0, third?.version ?? 0, "later");
      expect((yield* todos.advance("2026-12-22")).created).toBe(0);
      expect((yield* ofRepeat).map((each) => each.occursOn)).not.toContain("2026-12-22");
    }),
  ));

it("a suggestion becomes the recipient's own todo once accepted, and is gone (FR-33–35)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, ben, cat } = yield* prepare;
      const made = yield* todos.suggest(
        ben,
        cat,
        new SuggestionDraftRecord({ title: unique("Read a book"), dueOn: TODAY, photos: [] }),
      );
      expect((yield* todos.suggestions(ben)).map((each) => each.id)).toContain(made.id);
      expect((yield* todos.suggestions(cat)).map((each) => each.id)).toContain(made.id);
      expect(Option.isNone(yield* todos.accept(ben, made.id))).toBe(true);
      const accepted = Option.getOrThrow(yield* todos.accept(cat, made.id));
      expect(accepted).toMatchObject({ hold: "own", holderId: cat, dueOn: TODAY });
      expect((yield* todos.suggestions(ben)).map((each) => each.id)).not.toContain(made.id);

      const other = yield* todos.suggest(
        ben,
        cat,
        new SuggestionDraftRecord({ title: unique("Nap"), photos: [] }),
      );
      expect(yield* todos.closeSuggestion(ben, other.id)).toBe(true);
      expect(yield* todos.closeSuggestion(cat, other.id)).toBe(false);
    }),
  ));

it("a member who leaves frees their assigned and claimed todos and removes their own (FR-45, FR-46)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, lists, ann, ben, cat } = yield* prepare;
      const assigned = yield* todos.add(ann, draft("Sweep", { hold: "assigned", holderId: cat }));
      const posted = yield* todos.add(ann, draft("Paint", { hold: "open" }));
      yield* todos.claim(cat, posted.id);
      const own = yield* todos.add(cat, draft("Diary", { holderId: cat }));
      const done = yield* todos.add(cat, draft("Done one", { holderId: cat }));
      yield* todos.checkOff(cat, done.id, 1, false, TODAY);
      const hidden = yield* lists.add(
        cat,
        new ListDraftRecord({ name: unique("Mine"), private: true }),
      );
      yield* todos.suggest(
        ben,
        cat,
        new SuggestionDraftRecord({ title: unique("Hi"), photos: [] }),
      );

      yield* todos.removeMember(ann, cat);

      expect(Option.getOrThrow(yield* todos.get(ann, assigned.id))).toMatchObject({ hold: "open" });
      expect(Option.getOrThrow(yield* todos.get(ann, assigned.id)).holderId).toBeUndefined();
      expect(Option.getOrThrow(yield* todos.get(ann, posted.id)).holderId).toBeUndefined();
      expect(Option.getOrThrow(yield* todos.get(ann, own.id)).deleted).toBe(true);
      expect(Option.getOrThrow(yield* todos.get(ann, done.id))).toMatchObject({
        state: "done",
        holderId: cat,
        deleted: false,
      });
      expect(Option.isNone(yield* lists.get(cat, hidden.id))).toBe(true);
      expect(yield* todos.suggestions(cat)).toHaveLength(0);
      expect(yield* todos.list(ann, open)).toBeDefined();
    }),
  ));

it("only the todo whose reward was credited reads as approved", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, ledger, ann, ben } = yield* prepare;
      const paid = yield* todos.add(
        ann,
        draft("Paid", { hold: "assigned", holderId: ben, rewardCents: 10 }),
      );
      const other = yield* todos.add(ann, draft("Other", { hold: "assigned", holderId: ben }));
      yield* todos.checkOff(ben, paid.id, 1, true, TODAY);
      yield* ledger.approve(ann, paid.id, 2);
      expect(Option.getOrThrow(yield* todos.get(ben, paid.id)).approved).toBe(true);
      expect(Option.getOrThrow(yield* todos.get(ben, other.id)).approved).toBe(false);
    }),
  ));

it("a photo on a private list's todo is only its owner's to see (FR-38)", () =>
  runTest(
    Effect.gen(function* () {
      const { todos, lists, ben, cat } = yield* prepare;
      const hidden = yield* lists.add(
        ben,
        new ListDraftRecord({ name: unique("Secret"), private: true }),
      );
      const upload = new PhotoDraftRecord({
        upload: new PhotoUploadRecord({ contentType: "image/png", bytes: new Uint8Array([3]) }),
      });
      const secret = yield* todos.add(
        ben,
        draft("Hidden gift", { holderId: ben, listId: hidden.id, photos: [upload] }),
      );
      const photoId = secret.photoIds[0] ?? 0;
      expect(Option.isSome(yield* todos.photo(ben, photoId))).toBe(true);
      expect(Option.isNone(yield* todos.photo(cat, photoId))).toBe(true);
    }),
  ));
