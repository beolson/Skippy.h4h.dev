import { Manager } from "@h4hkit/service-ifx";
import {
  EntryDraftRecord,
  type EntryRecord,
  SendBackRecord,
  TodoAccessLedger,
  TodoAccessTodos,
  type TodoRecord,
} from "@h4hkit/skippy-todo-access-contract";
import {
  Balance,
  LedgerEntry,
  type Money,
  RewardRejected,
  type SendBack,
  TodoManagerRewards,
} from "@h4hkit/skippy-todo-manager-contract";
import { UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { Effect, Option } from "effect";
import {
  actorOf,
  changed,
  checkReward,
  forbidden,
  HouseholdTimeZone,
  invalid,
  isManager,
  notFound,
  tidy,
  todayIn,
  toTodo,
} from "./shared";

const toEntry = (record: EntryRecord) =>
  new LedgerEntry({
    id: record.id,
    memberId: record.memberId,
    kind: record.kind,
    amount: record.amountCents,
    ...(record.todoId === undefined ? {} : { todoId: record.todoId }),
    ...(record.todoTitle === undefined ? {} : { todoTitle: record.todoTitle }),
    ...(record.note === undefined ? {} : { note: record.note }),
    at: record.createdAt,
    ...(record.createdBy === undefined ? {} : { by: record.createdBy }),
  });

const managersOnly = (message = "Only a manager can do that.") =>
  new RewardRejected({ reason: "forbidden", message });
const rejected = (message: string) => new RewardRejected({ reason: "invalid", message });

/** The most one entry can be: $100,000. */
const maxEntryCents = 10_000_000;

/** Rewards, approval and balances (FR-17–26). */
export const TodoManagerRewardsLive = Manager.layer(
  TodoManagerRewards,
  Effect.gen(function* () {
    const todos = yield* TodoAccessTodos;
    const ledger = yield* TodoAccessLedger;
    const members = yield* UserAccessMembers;
    const today = todayIn(yield* HouseholdTimeZone);

    const asManager = (actorId: number) =>
      Effect.flatMap(actorOf(members, actorId), (actor) =>
        isManager(actor) ? Effect.void : Effect.fail(managersOnly()),
      );

    /** A todo waiting for approval. */
    const waitingTodo = (actorId: number, todoId: number) =>
      Effect.gen(function* () {
        const found = yield* todos.get(actorId, todoId).pipe(Effect.orDie);
        if (Option.isNone(found) || found.value.deleted) return yield* notFound(todoId);
        if (found.value.state !== "waiting") {
          return yield* rejected("That todo isn't waiting for approval.");
        }
        return found.value;
      });

    const result = (todoId: number) => (found: Option.Option<TodoRecord>) =>
      Effect.flatMap(today, (day) =>
        Option.match(found, {
          onNone: () => Effect.fail(notFound(todoId)),
          onSome: (todo) => Effect.succeed(toTodo(todo, day)),
        }),
      );

    const record = (
      actorId: number,
      memberId: number,
      kind: "payment" | "adjustment",
      amount: Money,
      note: string,
    ) =>
      Effect.gen(function* () {
        yield* asManager(actorId);
        const member = yield* actorOf(members, memberId);
        if (Option.isNone(member)) return yield* rejected("That member isn't in the household.");
        if (amount === 0 || Math.abs(amount) > maxEntryCents) {
          return yield* rejected("An amount is more than $0 and at most $100,000.");
        }
        const text = tidy(note);
        if (!text) return yield* rejected("Add a note saying what it is for.");
        const entry = yield* ledger
          .record(
            actorId,
            new EntryDraftRecord({
              memberId,
              kind,
              // A payment lowers what they are owed (FR-22).
              amountCents: kind === "payment" ? -amount : amount,
              note: text,
            }),
          )
          .pipe(Effect.orDie);
        return toEntry(entry);
      });

    return {
      reward: Effect.fn("TodoManagerRewards.reward")(function* (
        actorId: number,
        todoId: number,
        seen: number,
        amount: Option.Option<Money>,
      ) {
        const actor = yield* actorOf(members, actorId);
        if (!isManager(actor)) return yield* forbidden("Only a manager can set a reward.");
        const found = yield* todos.get(actorId, todoId).pipe(Effect.orDie);
        if (Option.isNone(found) || found.value.deleted) return yield* notFound(todoId);
        if (found.value.hold === "own") {
          return yield* invalid("A reward goes on assigned and up-for-grabs todos only.");
        }
        if (found.value.approved) return yield* invalid("Its reward was approved already.");
        const cents = yield* checkReward(Option.getOrUndefined(amount));
        const day = yield* today;
        const rewarded = yield* todos
          .reward(actorId, todoId, seen, Option.fromUndefinedOr(cents))
          .pipe(
            Effect.catchTags({
              TodoAccessError: (error) => Effect.die(error),
              StaleVersion: (error) => Effect.fail(changed(day)(error)),
            }),
          );
        return yield* result(todoId)(rewarded);
      }),

      waiting: Effect.fn("TodoManagerRewards.waiting")(function* (actorId: number) {
        yield* asManager(actorId);
        const day = yield* today;
        const all = yield* todos.waiting().pipe(Effect.orDie);
        return all.map((each) => toTodo(each, day));
      }),

      approve: Effect.fn("TodoManagerRewards.approve")(function* (
        actorId: number,
        todoId: number,
        seen: number,
      ) {
        yield* asManager(actorId);
        yield* waitingTodo(actorId, todoId);
        const day = yield* today;
        const approved = yield* ledger.approve(actorId, todoId, seen).pipe(
          Effect.catchTags({
            TodoAccessError: (error) => Effect.die(error),
            StaleVersion: (error) => Effect.fail(changed(day)(error)),
          }),
        );
        return yield* result(todoId)(approved);
      }),

      sendBack: Effect.fn("TodoManagerRewards.sendBack")(function* (
        actorId: number,
        todoId: number,
        seen: number,
        back: SendBack,
      ) {
        yield* asManager(actorId);
        const todo = yield* waitingTodo(actorId, todoId);
        const reason = tidy(back.reason);
        if (!reason) return yield* rejected("Say why it is sent back.");
        const day = yield* today;
        // Checked off in time, but sent back after its date: a new date, or it expires (FR-20).
        const late = todo.expiresOn !== undefined && todo.expiresOn < day;
        if (back.expiresOn !== undefined && back.expiresOn < day) {
          return yield* rejected("Its new expire-by date can't be in the past.");
        }
        if (late && back.expiresOn === undefined && !back.letExpire) {
          return yield* rejected(
            "Its expire-by date has passed: give it a new date, or let it expire.",
          );
        }
        const sent = yield* todos
          .sendBack(
            actorId,
            todoId,
            seen,
            new SendBackRecord({
              reason,
              ...(back.expiresOn === undefined ? {} : { expiresOn: back.expiresOn }),
            }),
          )
          .pipe(
            Effect.catchTags({
              TodoAccessError: (error) => Effect.die(error),
              StaleVersion: (error) => Effect.fail(changed(day)(error)),
            }),
          );
        return yield* result(todoId)(sent);
      }),

      balances: Effect.fn("TodoManagerRewards.balances")(function* (actorId: number) {
        const actor = yield* actorOf(members, actorId);
        if (Option.isNone(actor)) return [];
        const ids = isManager(actor)
          ? (yield* members.list().pipe(Effect.orDie)).map((each) => each.id)
          : [actorId];
        const balances = yield* ledger.balances(ids).pipe(Effect.orDie);
        return balances.map(
          (each) => new Balance({ memberId: each.memberId, balance: each.balanceCents }),
        );
      }),

      entries: Effect.fn("TodoManagerRewards.entries")(function* (
        actorId: number,
        memberId: number,
      ) {
        const actor = yield* actorOf(members, actorId);
        if (Option.isNone(actor) || (memberId !== actorId && !isManager(actor))) {
          return yield* managersOnly("You can see only your own balance.");
        }
        const entries = yield* ledger.entries(memberId).pipe(Effect.orDie);
        return entries.map(toEntry);
      }),

      pay: Effect.fn("TodoManagerRewards.pay")(function* (
        actorId: number,
        memberId: number,
        amount: Money,
        note: string,
      ) {
        if (amount < 0) return yield* rejected("A payment is more than $0.");
        return yield* record(actorId, memberId, "payment", amount, note);
      }),

      adjust: Effect.fn("TodoManagerRewards.adjust")(function* (
        actorId: number,
        memberId: number,
        amount: Money,
        note: string,
      ) {
        return yield* record(actorId, memberId, "adjustment", amount, note);
      }),
    };
  }),
);
