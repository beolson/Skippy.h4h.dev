import { ResourceAccess } from "@h4hkit/service-ifx";
import {
  AdvanceResult,
  BalanceRecord,
  EntryRecord,
  ListRecord,
  NotAllOwn,
  StaleVersion,
  SuggestionRecord,
  Taken,
  TodoAccessError,
  TodoAccessLedger,
  TodoAccessLists,
  TodoAccessTodos,
  TodoRecord,
} from "@h4hkit/skippy-todo-access-contract";
import {
  ListDraft,
  PhotoDraft,
  PhotoUpload,
  RepeatRule,
  SendBack,
  SuggestionDraft,
  TodoDraft,
  TodoManagerLists,
  TodoManagerRepeats,
  TodoManagerRewards,
  TodoManagerTodos,
  TodoQuery,
} from "@h4hkit/skippy-todo-manager-contract";
import { MemberRecord, UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { DateTime, Effect, Layer, Option } from "effect";
import { beforeEach, expect, test } from "vite-plus/test";
import {
  TodoManagerListsLive,
  TodoManagerRepeatsLive,
  TodoManagerRewardsLive,
  TodoManagerTodosLive,
} from "./index";

/** A record's fields as a plain object, to copy into a new record. */
const fieldsOf = <A extends object>(record: A) =>
  Object.fromEntries(Object.entries(record)) as { [K in keyof A]: A[K] };

// Stand-ins for the access packages, which this package must not depend on. ---------------------

const at = DateTime.makeUnsafe("2026-12-01T10:00:00Z");
const PAST = "2000-01-01";
const FUTURE = "2999-01-01";
const ANN = 1; // a manager
const BEN = 2; // a member
const CAT = 3; // a member
const GONE = 4; // removed

const member = (id: number, role: "manager" | "member", status: "active" | "removed" = "active") =>
  new MemberRecord({ id, displayName: `m${id}`, color: "teal", role, status });
const household = [
  member(ANN, "manager"),
  member(BEN, "member"),
  member(CAT, "member"),
  member(GONE, "member", "removed"),
];

const unused = () => Effect.die("not used here");
const stub = <S extends object>(partial: Partial<S>) =>
  new Proxy(partial, {
    get: (target, key) => (target as Record<PropertyKey, unknown>)[key] ?? unused,
  }) as S;

const Members = ResourceAccess.succeed(
  UserAccessMembers,
  stub<UserAccessMembers["Service"]>({
    get: (id) => Effect.succeed(Option.fromUndefinedOr(household.find((m) => m.id === id))),
    list: () => Effect.succeed(household),
  }),
);

type TodoFields = Partial<ConstructorParameters<typeof TodoRecord>[0]>;
const todo = (id: number, fields: TodoFields = {}) =>
  new TodoRecord({
    id,
    version: 1,
    title: `Todo ${id}`,
    hold: "own",
    holderId: BEN,
    state: "open",
    photoIds: [],
    deleted: false,
    approved: false,
    createdAt: at,
    createdBy: BEN,
    updatedAt: at,
    ...fields,
  });

const list = (id: number, fields: Partial<ConstructorParameters<typeof ListRecord>[0]> = {}) =>
  new ListRecord({
    id,
    name: `List ${id}`,
    private: false,
    left: 0,
    createdAt: at,
    createdBy: BEN,
    ...fields,
  });

/** What the stubs hold, and every call that changed something. */
let todos: Map<number, TodoRecord>;
let lists: Map<number, ListRecord>;
let calls: Array<{ op: string; args: ReadonlyArray<unknown> }>;
beforeEach(() => {
  todos = new Map();
  lists = new Map();
  calls = [];
});
const put = (record: TodoRecord) => void todos.set(record.id, record);
const called = (op: string) => calls.filter((each) => each.op === op).map((each) => each.args);

/** A change to a stored todo: stale unless `seen` matches; the next version otherwise. */
const change = (
  op: string,
  args: ReadonlyArray<unknown>,
  todoId: number,
  seen: number | undefined,
  fields: TodoFields,
) =>
  Effect.suspend(() => {
    calls.push({ op, args });
    const current = todos.get(todoId);
    if (!current) return Effect.succeed(Option.none<TodoRecord>());
    if (seen !== undefined && current.version !== seen) {
      return Effect.fail(new StaleVersion({ current }));
    }
    const next = new TodoRecord({ ...fieldsOf(current), ...fields, version: current.version + 1 });
    todos.set(todoId, next);
    return Effect.succeed(Option.some(next));
  });

/** A change that doesn't carry the version seen: never stale. */
const anyChange = (op: string, args: ReadonlyArray<unknown>, todoId: number, fields: TodoFields) =>
  change(op, args, todoId, undefined, fields).pipe(Effect.orDie);

const TodosStub = ResourceAccess.succeed(
  TodoAccessTodos,
  stub<TodoAccessTodos["Service"]>({
    get: (_viewer, id) => Effect.succeed(Option.fromUndefinedOr(todos.get(id))),
    list: (_viewer, query) =>
      Effect.succeed(
        [...todos.values()].filter(
          (each) =>
            !each.deleted &&
            (query.states.length === 0 || query.states.includes(each.state)) &&
            (query.holderId === undefined || each.holderId === query.holderId) &&
            (!query.unclaimed || (each.hold === "open" && each.holderId === undefined)) &&
            (query.listId === undefined || each.listId === query.listId),
        ),
      ),
    add: (actorId, draft) =>
      Effect.sync(() => {
        calls.push({ op: "add", args: [actorId, draft] });
        const id = todos.size + 100;
        const { photos: _photos, repeat: _repeat, today: _today, ...fields } = draft;
        const added = todo(id, { ...fields, holderId: draft.holderId, createdBy: actorId });
        put(added);
        return added;
      }),
    update: (actorId, id, seen, edit, scope) =>
      change("update", [actorId, id, seen, edit, scope], id, seen, { title: edit.title }),
    checkOff: (actorId, id, seen, waits, today) =>
      change("checkOff", [actorId, id, seen, waits, today], id, seen, {
        state: waits ? "waiting" : "done",
        doneBy: actorId,
      }),
    uncheck: (actorId, id, seen) =>
      change("uncheck", [actorId, id, seen], id, seen, { state: "open" }),
    remove: (actorId, id, seen, scope) =>
      Effect.map(
        change("remove", [actorId, id, seen, scope], id, seen, { deleted: true }),
        Option.isSome,
      ),
    deleted: () => Effect.succeed([...todos.values()].filter((each) => each.deleted)),
    restore: (actorId, id) =>
      todos.get(id)?.title === "too old"
        ? Effect.succeed(Option.none())
        : anyChange("restore", [actorId, id], id, { deleted: false }),
    claim: (actorId, id) =>
      todos.get(id)?.holderId !== undefined
        ? Effect.fail(new Taken({ todoId: id }))
        : anyChange("claim", [actorId, id], id, { holderId: actorId }),
    release: (actorId, id) => anyChange("release", [actorId, id], id, { holderId: undefined }),
    reassign: (actorId, id, seen, memberId) =>
      change("reassign", [actorId, id, seen, memberId], id, seen, {
        hold: "assigned",
        holderId: memberId,
      }),
    reoffer: (actorId, id, expiresOn) =>
      anyChange("reoffer", [actorId, id, expiresOn], id, { expiresOn }),
    reward: (actorId, id, seen, amount) =>
      change("reward", [actorId, id, seen, amount], id, seen, {
        rewardCents: Option.getOrUndefined(amount),
      }),
    sendBack: (actorId, id, seen, back) =>
      change("sendBack", [actorId, id, seen, back], id, seen, {
        state: "open",
        sentBackReason: back.reason,
      }),
    waiting: () => Effect.succeed([...todos.values()].filter((each) => each.state === "waiting")),
    dated: () => Effect.succeed([...todos.values()]),
    advance: (today) =>
      today === "fail"
        ? Effect.fail(new TodoAccessError({ message: "down" }))
        : Effect.sync(() => {
            calls.push({ op: "advance", args: [today] });
            return new AdvanceResult({ created: 2, missed: 1 });
          }),
    suggestions: (memberId) =>
      Effect.succeed([
        new SuggestionRecord({
          id: 1,
          memberId,
          title: "For me",
          photoIds: [],
          createdAt: at,
          createdBy: CAT,
        }),
        new SuggestionRecord({
          id: 2,
          memberId: CAT,
          title: "From me",
          photoIds: [],
          createdAt: at,
          createdBy: memberId,
        }),
      ]),
    suggest: (actorId, memberId, draft) =>
      Effect.sync(() => {
        calls.push({ op: "suggest", args: [actorId, memberId, draft] });
        return new SuggestionRecord({
          id: 9,
          memberId,
          title: draft.title,
          photoIds: [],
          createdAt: at,
          createdBy: actorId,
        });
      }),
    closeSuggestion: (_actor, id) => Effect.succeed(id === 1),
  }),
);

const ListsStub = ResourceAccess.succeed(
  TodoAccessLists,
  stub<TodoAccessLists["Service"]>({
    get: (viewer, id) =>
      Effect.succeed(
        Option.filter(
          Option.fromUndefinedOr(lists.get(id)),
          (each) => !each.private || each.createdBy === viewer,
        ),
      ),
    list: () => Effect.succeed([...lists.values()]),
    add: (actorId, draft) => Effect.succeed(list(50, { ...fieldsOf(draft), createdBy: actorId })),
    update: (_actor, id, draft) =>
      draft.private && lists.get(id)?.name === "mixed"
        ? Effect.fail(new NotAllOwn({ listId: id }))
        : Effect.succeed(
            Option.map(Option.fromUndefinedOr(lists.get(id)), (each) =>
              list(id, { ...fieldsOf(each), ...fieldsOf(draft) }),
            ),
          ),
    archive: (_actor, id) =>
      Effect.succeed(
        Option.map(Option.fromUndefinedOr(lists.get(id)), (each) =>
          list(id, { ...fieldsOf(each), archivedAt: at }),
        ),
      ),
    remove: (actorId, id, choice) =>
      Effect.sync(() => {
        calls.push({ op: "removeList", args: [actorId, id, choice] });
        return lists.delete(id);
      }),
  }),
);

const LedgerStub = ResourceAccess.succeed(
  TodoAccessLedger,
  stub<TodoAccessLedger["Service"]>({
    approve: (actorId, id, seen) =>
      change("approve", [actorId, id, seen], id, seen, { state: "done", approved: true }),
    record: (actorId, entry) =>
      Effect.sync(() => {
        calls.push({ op: "record", args: [actorId, entry] });
        return new EntryRecord({
          id: 1,
          memberId: entry.memberId,
          kind: entry.kind,
          amountCents: entry.amountCents,
          note: entry.note,
          createdAt: at,
          createdBy: actorId,
        });
      }),
    balances: (ids) =>
      Effect.succeed(ids.map((memberId) => new BalanceRecord({ memberId, balanceCents: 100 }))),
    entries: () => Effect.succeed([]),
  }),
);

const Accesses = Layer.mergeAll(Members, TodosStub, ListsStub, LedgerStub);
const Managers = Layer.mergeAll(
  TodoManagerTodosLive,
  TodoManagerListsLive,
  TodoManagerRewardsLive,
  TodoManagerRepeatsLive,
).pipe(Layer.provide(Accesses));

const run = <A, E>(
  effect: Effect.Effect<
    A,
    E,
    TodoManagerTodos | TodoManagerLists | TodoManagerRewards | TodoManagerRepeats
  >,
) => Effect.runPromise(effect.pipe(Effect.provide(Managers)));

const draft = (title: string, more: Partial<ConstructorParameters<typeof TodoDraft>[0]> = {}) =>
  new TodoDraft({ title, photos: [], ...more });

const Todos = TodoManagerTodos;
const flip = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.flip(effect);

// Todos ------------------------------------------------------------------------------------------

test("a todo needs only a title, and has at most one date (FR-1)", async () => {
  expect(await run(Todos.use((m) => flip(m.add(BEN, draft("  ")))))).toMatchObject({
    _tag: "TodoRejected",
    reason: "invalid",
  });
  expect(
    await run(
      Todos.use((m) => flip(m.add(BEN, draft("Mow", { dueOn: FUTURE, expiresOn: FUTURE })))),
    ),
  ).toMatchObject({ message: "A todo has a due date or an expire-by date, not both." });
  const added = await run(Todos.use((m) => m.add(BEN, draft(" Mow  the lawn "))));
  expect(added).toMatchObject({ title: "Mow the lawn", hold: "own", holderId: BEN });
});

test("a photo must be an image of at most 10 MB", async () => {
  const upload = new PhotoUpload({ contentType: "text/plain", bytes: new Uint8Array([1]) });
  const error = await run(
    Todos.use((m) => flip(m.add(BEN, draft("Mow", { photos: [new PhotoDraft({ upload })] })))),
  );
  expect(error).toMatchObject({ message: "A photo must be an image." });
});

test("a repeat's lead days are from 0 to the time between occurrences (FR-29)", async () => {
  const rule = new RepeatRule({ kind: "weeks", weekdays: [], every: 1, leadDays: 8 });
  expect(
    await run(Todos.use((m) => flip(m.add(BEN, draft("Bins", { repeat: rule }))))),
  ).toMatchObject({
    message: "Each one can appear from 0 to 7 days ahead.",
  });
  const weekdays = new RepeatRule({ kind: "weekdays", weekdays: [], every: 1, leadDays: 0 });
  expect(
    await run(Todos.use((m) => flip(m.add(BEN, draft("Bins", { repeat: weekdays }))))),
  ).toMatchObject({
    message: "Choose at least one weekday.",
  });
});

test("only a manager offers a reward, and only on assigned or up-for-grabs todos (FR-13, FR-17)", async () => {
  expect(
    await run(Todos.use((m) => flip(m.add(ANN, draft("Mine", { reward: 100 }))))),
  ).toMatchObject({
    reason: "forbidden",
  });
  expect(
    await run(Todos.use((m) => flip(m.post(BEN, draft("Grab", { reward: 100 }))))),
  ).toMatchObject({
    reason: "forbidden",
  });
  const posted = await run(Todos.use((m) => m.post(ANN, draft("Grab", { reward: 250 }))));
  expect(posted).toMatchObject({ hold: "open", reward: 250 });
  expect(posted.holderId).toBeUndefined();
});

test("a manager assigns a todo straight onto a member's todos, showing who assigned it (FR-9)", async () => {
  expect(await run(Todos.use((m) => flip(m.assign(BEN, CAT, draft("Dishes")))))).toMatchObject({
    reason: "forbidden",
  });
  expect(await run(Todos.use((m) => flip(m.assign(ANN, GONE, draft("Dishes")))))).toMatchObject({
    message: "That member isn't in the household.",
  });
  const assigned = await run(Todos.use((m) => m.assign(ANN, BEN, draft("Dishes"))));
  expect(assigned).toMatchObject({ hold: "assigned", holderId: BEN, assignedBy: ANN });
});

test("a private list holds only its owner's own todos; an archived list takes none (FR-38, FR-42)", async () => {
  lists.set(7, list(7, { private: true, createdBy: CAT }));
  lists.set(8, list(8, { archivedAt: at }));
  lists.set(9, list(9, { private: true, createdBy: ANN }));
  expect(await run(Todos.use((m) => flip(m.add(BEN, draft("X", { listId: 7 })))))).toMatchObject({
    message: "That list no longer exists.",
  });
  expect(await run(Todos.use((m) => flip(m.add(BEN, draft("X", { listId: 8 })))))).toMatchObject({
    message: '"List 8" is archived: choose another list.',
  });
  expect(
    await run(Todos.use((m) => flip(m.assign(ANN, BEN, draft("X", { listId: 9 }))))),
  ).toMatchObject({
    message: "Only your own todos can go on your private list.",
  });
});

test("only the member edits or deletes their own todo, managers included (FR-4)", async () => {
  put(todo(1));
  const byManager = await run(Todos.use((m) => flip(m.update(ANN, 1, 1, draft("Changed"), "one"))));
  expect(byManager).toMatchObject({ _tag: "TodoRejected", reason: "forbidden" });
  expect(await run(Todos.use((m) => flip(m.remove(ANN, 1, 1, "one"))))).toMatchObject({
    reason: "forbidden",
  });
  expect(await run(Todos.use((m) => m.update(BEN, 1, 1, draft("Changed"), "one")))).toMatchObject({
    title: "Changed",
    version: 2,
  });
});

test("an assigned todo is the member's to check off, a manager's to change (FR-10)", async () => {
  put(todo(1, { hold: "assigned", holderId: BEN, assignedBy: ANN, createdBy: ANN }));
  expect(
    await run(Todos.use((m) => flip(m.update(BEN, 1, 1, draft("Mine now"), "one")))),
  ).toMatchObject({
    reason: "forbidden",
  });
  expect(await run(Todos.use((m) => flip(m.remove(BEN, 1, 1, "one"))))).toMatchObject({
    reason: "forbidden",
  });
  expect(await run(Todos.use((m) => m.update(ANN, 1, 1, draft("Better"), "one")))).toMatchObject({
    title: "Better",
  });
  expect(await run(Todos.use((m) => m.reassign(ANN, 1, 2, CAT)))).toMatchObject({ holderId: CAT });
  expect(await run(Todos.use((m) => flip(m.reassign(BEN, 1, 3, BEN))))).toMatchObject({
    reason: "forbidden",
  });
});

test("whoever posted it edits it until it is claimed; the claimer only checks off or releases (FR-16)", async () => {
  put(todo(1, { hold: "open", holderId: undefined, createdBy: CAT }));
  expect(
    await run(Todos.use((m) => m.update(CAT, 1, 1, draft("Posted"), "one").pipe(Effect.as("ok")))),
  ).toBe("ok");
  await run(Todos.use((m) => m.claim(BEN, 1)));
  expect(
    await run(Todos.use((m) => flip(m.update(CAT, 1, 3, draft("Again"), "one")))),
  ).toMatchObject({
    reason: "forbidden",
  });
  expect(
    await run(Todos.use((m) => flip(m.update(BEN, 1, 3, draft("Mine"), "one")))),
  ).toMatchObject({
    reason: "forbidden",
  });
});

test("a change from a stale version is refused with the todo as it is now (FR-8)", async () => {
  put(todo(1, { version: 3, title: "Now" }));
  const error = await run(Todos.use((m) => flip(m.update(BEN, 1, 2, draft("Old"), "one"))));
  expect(error).toMatchObject({ _tag: "TodoChanged", current: { version: 3, title: "Now" } });
});

test("checking off a rewarded todo waits for approval; a manager's, or one without a reward, is done (FR-11, FR-18, FR-21)", async () => {
  put(todo(1, { hold: "assigned", holderId: BEN, rewardCents: 500 }));
  put(todo(2, { hold: "assigned", holderId: BEN }));
  put(todo(3, { hold: "assigned", holderId: ANN, rewardCents: 500 }));
  expect(await run(Todos.use((m) => m.checkOff(BEN, 1, 1)))).toMatchObject({ state: "waiting" });
  expect(await run(Todos.use((m) => m.checkOff(BEN, 2, 1)))).toMatchObject({ state: "done" });
  expect(await run(Todos.use((m) => m.checkOff(ANN, 3, 1)))).toMatchObject({ state: "done" });
  expect(called("checkOff").map((args) => args[3])).toEqual([true, false, false]);
});

test("only whoever holds a todo checks it off, and not once it has expired (FR-12, FR-14)", async () => {
  put(todo(1, { hold: "open", holderId: undefined, createdBy: ANN }));
  put(todo(2, { holderId: BEN, expiresOn: PAST }));
  expect(await run(Todos.use((m) => flip(m.checkOff(BEN, 1, 1))))).toMatchObject({
    message: "Claim it first, then check it off.",
  });
  expect(await run(Todos.use((m) => flip(m.checkOff(BEN, 2, 1))))).toMatchObject({
    reason: "invalid",
  });
  expect(called("checkOff")).toHaveLength(0);
});

test("a todo can be unchecked until its reward is approved (FR-5)", async () => {
  put(todo(1, { state: "done", doneBy: BEN }));
  put(todo(2, { state: "done", doneBy: BEN, approved: true, hold: "assigned" }));
  expect(await run(Todos.use((m) => m.uncheck(BEN, 1, 1)))).toMatchObject({ state: "open" });
  expect(await run(Todos.use((m) => flip(m.uncheck(BEN, 2, 1))))).toMatchObject({
    message: "Its reward was approved, so it stays done.",
  });
});

test("the board: the member's todos, up for grabs, and expired apart (FR-2, FR-12)", async () => {
  put(todo(1, { holderId: BEN, dueOn: PAST }));
  put(todo(2, { hold: "assigned", holderId: BEN, expiresOn: PAST }));
  put(todo(3, { hold: "open", holderId: undefined }));
  put(todo(4, { holderId: BEN, state: "done", doneAt: at }));
  const board = await run(Todos.use((m) => m.list(BEN, new TodoQuery({ done: false }))));
  expect(board.todos.map((each) => [each.id, each.overdue])).toEqual([[1, true]]);
  expect(board.upForGrabs.map((each) => each.id)).toEqual([3]);
  expect(board.expired.map((each) => each.id)).toEqual([2]);
  const managers = await run(Todos.use((m) => m.list(ANN, new TodoQuery({ done: false }))));
  expect(managers.expired.map((each) => each.id)).toEqual([2]);
  const done = await run(Todos.use((m) => m.list(BEN, new TodoQuery({ done: true }))));
  expect(done.todos.map((each) => each.id)).toEqual([4]);
});

test("a manager offers an expired todo again with a new date (FR-12)", async () => {
  put(todo(1, { hold: "assigned", holderId: BEN, expiresOn: PAST }));
  expect(await run(Todos.use((m) => flip(m.reoffer(BEN, 1, FUTURE))))).toMatchObject({
    reason: "forbidden",
  });
  expect(await run(Todos.use((m) => m.reoffer(ANN, 1, FUTURE)))).toMatchObject({
    expiresOn: FUTURE,
    expired: false,
  });
});

test("the second claim is told it was taken; the claimer or a manager releases it (FR-14, FR-15)", async () => {
  put(todo(1, { hold: "open", holderId: undefined, createdBy: ANN }));
  expect(await run(Todos.use((m) => m.claim(BEN, 1)))).toMatchObject({ holderId: BEN });
  expect(await run(Todos.use((m) => flip(m.claim(CAT, 1))))).toMatchObject({
    _tag: "AlreadyClaimed",
  });
  expect(await run(Todos.use((m) => flip(m.release(CAT, 1))))).toMatchObject({
    reason: "forbidden",
  });
  const released = await run(Todos.use((m) => m.release(ANN, 1)));
  expect(released.holderId).toBeUndefined();
});

test("deleted todos are offered back only to whoever could delete them, within 30 days (FR-6)", async () => {
  put(todo(1, { deleted: true }));
  put(todo(2, { deleted: true, holderId: CAT }));
  put(todo(3, { deleted: true, title: "too old" }));
  const deleted = await run(Todos.use((m) => m.deleted(BEN)));
  expect(deleted.map((each) => each.id)).toEqual([1, 3]);
  expect(await run(Todos.use((m) => m.restore(BEN, 1)))).toMatchObject({ id: 1 });
  expect(await run(Todos.use((m) => flip(m.restore(ANN, 2))))).toMatchObject({
    reason: "forbidden",
  });
  expect(await run(Todos.use((m) => flip(m.restore(BEN, 3))))).toMatchObject({
    message: "It was deleted over 30 days ago, and is gone for good.",
  });
});

test("the calendar shows dated todos, open ones marked, and not expired ones (FR-43)", async () => {
  put(todo(1, { dueOn: FUTURE }));
  put(todo(2, { hold: "open", holderId: undefined, expiresOn: FUTURE }));
  put(todo(3, { expiresOn: PAST }));
  const dated = await run(Todos.use((m) => m.calendar(BEN, PAST, FUTURE)));
  expect(dated.map((each) => [each.id, each.dateKind, each.upForGrabs])).toEqual([
    [1, "due", false],
    [2, "expires", true],
  ]);
});

test("suggestions: to another member, waiting apart; the suggester sees only those still waiting (FR-33–35)", async () => {
  expect(
    await run(
      Todos.use((m) => flip(m.suggest(BEN, BEN, new SuggestionDraft({ title: "X", photos: [] })))),
    ),
  ).toMatchObject({
    message: "Add it to your own todos instead.",
  });
  expect(
    await run(
      Todos.use((m) => flip(m.suggest(BEN, GONE, new SuggestionDraft({ title: "X", photos: [] })))),
    ),
  ).toMatchObject({
    message: "That member isn't in the household.",
  });
  const made = await run(
    Todos.use((m) => m.suggest(BEN, CAT, new SuggestionDraft({ title: " Read ", photos: [] }))),
  );
  expect(made).toMatchObject({ memberId: CAT, title: "Read", suggestedBy: BEN });
  const mine = await run(Todos.use((m) => m.suggestions(BEN)));
  expect(mine.forMe.map((each) => each.title)).toEqual(["For me"]);
  expect(mine.sent.map((each) => each.title)).toEqual(["From me"]);
  expect(await run(Todos.use((m) => flip(m.withdraw(BEN, 5))))).toMatchObject({
    _tag: "SuggestionNotFound",
  });
});

// Rewards ----------------------------------------------------------------------------------------

test("only managers set rewards, see what waits, approve and send back (FR-17–19)", async () => {
  put(todo(1, { hold: "assigned", holderId: BEN, state: "waiting", rewardCents: 300 }));
  const Rewards = TodoManagerRewards;
  expect(await run(Rewards.use((m) => flip(m.waiting(BEN))))).toMatchObject({
    reason: "forbidden",
  });
  expect(await run(Rewards.use((m) => flip(m.approve(BEN, 1, 1))))).toMatchObject({
    reason: "forbidden",
  });
  expect((await run(Rewards.use((m) => m.waiting(ANN)))).map((each) => each.id)).toEqual([1]);
  expect(await run(Rewards.use((m) => m.approve(ANN, 1, 1)))).toMatchObject({
    state: "done",
    approved: true,
  });
  expect(await run(Rewards.use((m) => flip(m.approve(ANN, 1, 2))))).toMatchObject({
    message: "That todo isn't waiting for approval.",
  });
});

test("a reward goes on assigned and up-for-grabs todos, until approval (FR-17)", async () => {
  put(todo(1));
  put(todo(2, { hold: "open", holderId: undefined }));
  const Rewards = TodoManagerRewards;
  expect(await run(Rewards.use((m) => flip(m.reward(ANN, 1, 1, Option.some(100)))))).toMatchObject({
    reason: "invalid",
  });
  expect(await run(Rewards.use((m) => m.reward(ANN, 2, 1, Option.some(100))))).toMatchObject({
    reward: 100,
  });
  expect(await run(Rewards.use((m) => flip(m.reward(ANN, 2, 2, Option.some(0)))))).toMatchObject({
    reason: "invalid",
  });
});

test("sending back after the expire-by date needs a new date or letting it expire (FR-19, FR-20)", async () => {
  put(
    todo(1, { hold: "assigned", holderId: BEN, state: "waiting", rewardCents: 1, expiresOn: PAST }),
  );
  const Rewards = TodoManagerRewards;
  const back = (more: Partial<ConstructorParameters<typeof SendBack>[0]>) =>
    new SendBack({ reason: "Not done", letExpire: false, ...more });
  expect(await run(Rewards.use((m) => flip(m.sendBack(ANN, 1, 1, back({})))))).toMatchObject({
    message: "Its expire-by date has passed: give it a new date, or let it expire.",
  });
  expect(
    await run(Rewards.use((m) => flip(m.sendBack(ANN, 1, 1, back({ reason: " " }))))),
  ).toMatchObject({
    message: "Say why it is sent back.",
  });
  expect(
    await run(Rewards.use((m) => m.sendBack(ANN, 1, 1, back({ letExpire: true })))),
  ).toMatchObject({
    state: "open",
    sentBackReason: "Not done",
  });
});

test("payments lower a balance and adjustments go either way, with a note (FR-22–24)", async () => {
  const Rewards = TodoManagerRewards;
  expect(await run(Rewards.use((m) => flip(m.pay(BEN, CAT, 100, "Cash"))))).toMatchObject({
    reason: "forbidden",
  });
  expect(await run(Rewards.use((m) => flip(m.pay(ANN, CAT, 100, " "))))).toMatchObject({
    message: "Add a note saying what it is for.",
  });
  expect(await run(Rewards.use((m) => m.pay(ANN, CAT, 700, "Cash")))).toMatchObject({
    kind: "payment",
    amount: -700,
  });
  expect(await run(Rewards.use((m) => m.adjust(ANN, CAT, -150, "Fix")))).toMatchObject({
    kind: "adjustment",
    amount: -150,
  });
});

test("members see only their own balance and entries; managers see everyone's (FR-26)", async () => {
  const Rewards = TodoManagerRewards;
  expect((await run(Rewards.use((m) => m.balances(BEN)))).map((each) => each.memberId)).toEqual([
    BEN,
  ]);
  expect((await run(Rewards.use((m) => m.balances(ANN)))).map((each) => each.memberId)).toEqual([
    ANN,
    BEN,
    CAT,
    GONE,
  ]);
  expect(await run(Rewards.use((m) => flip(m.entries(BEN, CAT))))).toMatchObject({
    reason: "forbidden",
  });
  expect(await run(Rewards.use((m) => m.entries(BEN, BEN)))).toEqual([]);
});

// Lists ------------------------------------------------------------------------------------------

test("a shared list's creator and managers change it; only the creator makes it private (FR-40)", async () => {
  lists.set(1, list(1, { createdBy: BEN }));
  lists.set(2, list(2, { createdBy: BEN, name: "mixed" }));
  const Lists = TodoManagerLists;
  expect(
    await run(
      Lists.use((m) => flip(m.update(CAT, 1, new ListDraft({ name: "X", private: false })))),
    ),
  ).toMatchObject({
    reason: "forbidden",
  });
  expect(
    await run(
      Lists.use((m) => m.update(ANN, 1, new ListDraft({ name: "Renamed", private: false }))),
    ),
  ).toMatchObject({
    name: "Renamed",
  });
  expect(
    await run(
      Lists.use((m) => flip(m.update(ANN, 1, new ListDraft({ name: "X", private: true })))),
    ),
  ).toMatchObject({
    message: "Only whoever made the list can make it private.",
  });
  expect(
    await run(
      Lists.use((m) => flip(m.update(BEN, 2, new ListDraft({ name: "mixed", private: true })))),
    ),
  ).toMatchObject({
    message: "It can be made private only while every todo on it is your own.",
  });
});

test("deleting a shared list keeps its todos; a private one's can go with it (FR-41)", async () => {
  lists.set(1, list(1, { createdBy: BEN }));
  lists.set(2, list(2, { createdBy: BEN, private: true }));
  const Lists = TodoManagerLists;
  expect(await run(Lists.use((m) => flip(m.remove(BEN, 1, "remove"))))).toMatchObject({
    reason: "invalid",
  });
  await run(Lists.use((m) => m.remove(BEN, 1, "keep")));
  await run(Lists.use((m) => m.remove(BEN, 2, "remove")));
  expect(called("removeList")).toEqual([
    [BEN, 1, "keep"],
    [BEN, 2, "remove"],
  ]);
});

test("a list shows all its todos, whoever they belong to, open first (FR-37)", async () => {
  lists.set(1, list(1, { left: 1 }));
  put(todo(1, { listId: 1, state: "done", holderId: CAT }));
  put(todo(2, { listId: 1, holderId: BEN }));
  const detail = await run(TodoManagerLists.use((m) => m.get(ANN, 1)));
  expect(detail.todos.map((each) => each.id)).toEqual([2, 1]);
  expect(detail.list.left).toBe(1);
});

// Repeats ----------------------------------------------------------------------------------------

test("the timer advances the repeats to the household's today (FR-27)", async () => {
  const advanced = await run(TodoManagerRepeats.use((m) => m.advance()));
  expect(advanced).toMatchObject({ created: 2, missed: 1 });
  expect(called("advance")[0]?.[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
