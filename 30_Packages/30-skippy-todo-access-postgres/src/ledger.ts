import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import {
  BalanceRecord,
  type EntryDraftRecord,
  EntryRecord,
  TodoAccessError,
  TodoAccessLedger,
} from "@h4hkit/skippy-todo-access-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { type Context, Effect, Option } from "effect";
import { ledgerEntries, todos } from "./schema";
import {
  entryKindIds,
  entryKindOf,
  failing,
  fieldsOf,
  fromDate,
  now,
  optional,
  stateIds,
  TodoStore,
  toTodo,
} from "./shared";

const toEntry = (
  row: typeof ledgerEntries.$inferSelect,
  todo: { readonly rootTodoId: number; readonly title: string } | null,
) =>
  new EntryRecord({
    id: row.id,
    memberId: row.memberId,
    kind: entryKindOf(row.kindId),
    amountCents: row.amountCents,
    ...optional("todoId", todo?.rootTodoId),
    ...optional("todoTitle", todo?.title),
    ...optional("note", row.note),
    createdAt: fromDate(row.createdAt),
    ...optional("createdBy", row.createdBy),
  });

/** The balance ledger: entries are only ever added (FR-25). */
class Ledger
  extends ResourceAccess.Base(TodoAccessLedger)
  implements Context.Service.Shape<typeof TodoAccessLedger>
{
  constructor(private readonly store: TodoStore) {
    super();
  }

  private get db() {
    return this.store.db;
  }

  approve(actorId: number, todoId: number, seen: number) {
    return this.store
      .change(
        todoId,
        actorId,
        seen,
        (current) =>
          Effect.succeed(
            current.row.stateId !== stateIds.waiting
              ? undefined
              : { ...fieldsOf(current), stateId: stateIds.done, sentBackReason: null },
          ),
        {
          // In the same transaction: done and credited together, and the version is unique in the
          // ledger, so the reward is credited once (FR-18).
          after: (next, tx, at) => {
            const amount = next.row.rewardCents ?? 0;
            const memberId = next.row.doneBy ?? next.row.holderId;
            return amount === 0 || memberId === null
              ? Effect.void
              : tx.insert(ledgerEntries).values({
                  memberId,
                  kindId: entryKindIds.reward,
                  amountCents: amount,
                  todoId: next.row.id,
                  createdAt: at,
                  createdBy: actorId,
                  updatedAt: at,
                  updatedBy: actorId,
                });
          },
        },
      )
      .pipe(
        Effect.map(Option.map(toTodo)),
        failing("The todo could not be approved."),
        Effect.withSpan("TodoAccessLedger.approve"),
      );
  }

  record(actorId: number, entry: EntryDraftRecord) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      const [row] = yield* this.db
        .insert(ledgerEntries)
        .values({
          memberId: entry.memberId,
          kindId: entryKindIds[entry.kind],
          amountCents: entry.amountCents,
          note: entry.note,
          createdAt: at,
          createdBy: actorId,
          updatedAt: at,
          updatedBy: actorId,
        })
        .returning();
      if (!row) return yield* new TodoAccessError({ message: "The entry was not stored." });
      return toEntry(row, null);
    }).pipe(failing("The entry could not be added."), Effect.withSpan("TodoAccessLedger.record"));
  }

  balances(memberIds: ReadonlyArray<number>) {
    return Effect.gen({ self: this }, function* () {
      if (memberIds.length === 0) return [];
      const sums = yield* this.db
        .select({
          memberId: ledgerEntries.memberId,
          total: sql<number>`coalesce(sum(${ledgerEntries.amountCents}), 0)::int`,
        })
        .from(ledgerEntries)
        .where(inArray(ledgerEntries.memberId, [...memberIds]))
        .groupBy(ledgerEntries.memberId);
      return memberIds.map(
        (memberId) =>
          new BalanceRecord({
            memberId,
            balanceCents: Number(sums.find((each) => each.memberId === memberId)?.total ?? 0),
          }),
      );
    }).pipe(
      failing("The balances could not be read."),
      Effect.withSpan("TodoAccessLedger.balances"),
    );
  }

  entries(memberId: number) {
    return this.db
      .select({
        row: ledgerEntries,
        todo: { rootTodoId: todos.rootTodoId, title: todos.title },
      })
      .from(ledgerEntries)
      .leftJoin(todos, eq(todos.id, ledgerEntries.todoId))
      .where(eq(ledgerEntries.memberId, memberId))
      .orderBy(desc(ledgerEntries.createdAt), desc(ledgerEntries.id))
      .pipe(
        Effect.map((rows) => rows.map((each) => toEntry(each.row, each.todo))),
        failing("The entries could not be read."),
        Effect.withSpan("TodoAccessLedger.entries"),
      );
  }
}

/** The ledger in Postgres. */
export const TodoAccessLedgerPostgres = ResourceAccess.layer(
  TodoAccessLedger,
  Effect.gen(function* () {
    const { drizzle } = yield* DatabaseUtility;
    return new Ledger(new TodoStore(drizzle));
  }),
);
