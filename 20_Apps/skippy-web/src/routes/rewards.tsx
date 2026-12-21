import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { SendBack, type Todo } from "@h4hkit/skippy-todo-manager-contract";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Header } from "@/components/header";
import { MemberSwatch } from "@/components/member-swatch";
import { ErrorAlert, useChange } from "@/components/todos/use-change";
import { dayLabel, momentLabel, nameOf, today } from "@/lib/kitchen";
import { useSession } from "@/lib/session";
import { money, parseMoney } from "@/lib/todos";
import { decode, encode } from "@/lib/wire";
import {
  approveTodo,
  BalancesView,
  EntriesView,
  getBalances,
  getEntries,
  getWaiting,
  recordEntry,
  SendBackInput,
  sendBackTodo,
  TodosView,
} from "@/server/todos";

type Search = { member?: number };

/**
 * Rewards: for managers, what waits for approval (FR-18–20) and everyone's balances, with
 * payments and adjustments (FR-22–24); for a member, their own balance and entries (FR-26).
 */
export const Route = createFileRoute("/rewards")({
  validateSearch: (search: Record<string, unknown>): Search =>
    typeof search.member === "number" ? { member: search.member } : {},
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    const session = context.session as { member?: { id: number; role: string } };
    const me = session.member!;
    const manager = me.role === "manager";
    const memberId = manager ? deps.member : me.id;
    const [balances, waiting, entries] = await Promise.all([
      getBalances(),
      manager ? getWaiting() : Promise.resolve(undefined),
      memberId === undefined ? Promise.resolve(undefined) : getEntries({ data: { memberId } }),
    ]);
    return { session: context.session, balances, waiting, entries, memberId };
  },
  component: Rewards,
});

function Rewards() {
  const data = Route.useLoaderData();
  const navigate = Route.useNavigate();
  const session = useSession(data.session);
  const me = session.member!;
  const isManager = me.role === "manager";
  const balances = useMemo(() => decode(BalancesView, data.balances), [data.balances]);
  const waiting: ReadonlyArray<Todo> = useMemo(
    () => (data.waiting?.ok ? decode(TodosView, data.waiting.value) : []),
    [data.waiting],
  );
  const entries = useMemo(
    () => (data.entries?.ok ? decode(EntriesView, data.entries.value) : undefined),
    [data.entries],
  );
  const { busy, error, change } = useChange();
  const shown = data.memberId;

  return (
    <div className="min-h-svh">
      <Header member={me} />
      <main className="grid max-w-4xl gap-4 p-4">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-semibold">
            {isManager ? "Rewards and balances" : "My balance"}
          </h1>
          <Link to="/todos" className="ml-auto text-sm underline">
            Todos
          </Link>
        </div>
        <ErrorAlert error={error} />

        {isManager && (
          <section aria-label="Waiting for approval" className="grid gap-2">
            <h2 className="font-semibold">Waiting for approval</h2>
            {waiting.length === 0 && (
              <p className="text-sm text-muted-foreground">Nothing is waiting.</p>
            )}
            <ul className="grid gap-1">
              {waiting.map((todo) => (
                <Waiting
                  key={todo.id}
                  todo={todo}
                  members={session.members}
                  busy={busy}
                  change={change}
                />
              ))}
            </ul>
          </section>
        )}

        <section aria-label="Balances" className="grid gap-2">
          <h2 className="font-semibold">{isManager ? "Balances" : "Balance"}</h2>
          {balances.length === 0 && (
            <p className="text-sm text-muted-foreground">No balances yet.</p>
          )}
          <ul className="grid gap-1">
            {balances.map((balance) => {
              const member = session.members.find((each) => each.id === balance.memberId);
              return (
                <li
                  key={balance.memberId}
                  aria-label={nameOf(session.members, balance.memberId)}
                  className={`flex items-center gap-2 rounded-md border p-2 text-sm ${shown === balance.memberId ? "border-primary" : ""}`}
                >
                  {member && <MemberSwatch member={member} />}
                  <span className="font-medium">{nameOf(session.members, balance.memberId)}</span>
                  <span className={balance.balance < 0 ? "text-destructive" : ""}>
                    {money(balance.balance)}
                  </span>
                  {isManager && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto"
                      onClick={() => navigate({ search: { member: balance.memberId } })}
                    >
                      Entries
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {isManager && shown !== undefined && (
          <RecordEntry key={shown} memberId={shown} busy={busy} change={change} />
        )}

        {shown !== undefined && (
          <section aria-label="Entries" className="grid gap-2">
            <h2 className="font-semibold">
              {shown === me.id ? "Your entries" : `${nameOf(session.members, shown)}'s entries`}
            </h2>
            {entries === undefined && (
              <p className="text-sm text-destructive">The entries couldn't be loaded.</p>
            )}
            {entries?.length === 0 && (
              <p className="text-sm text-muted-foreground">No entries yet.</p>
            )}
            {entries && entries.length > 0 && (
              <table className="text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-3 font-normal">When</th>
                    <th className="py-1 pr-3 font-normal">What</th>
                    <th className="py-1 pr-3 font-normal">By</th>
                    <th className="py-1 text-right font-normal">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id} className="border-t">
                      <td className="py-1 pr-3 whitespace-nowrap">{momentLabel(entry.at)}</td>
                      <td className="py-1 pr-3">
                        <span className="text-xs text-muted-foreground">
                          {entry.kind === "reward"
                            ? "Reward"
                            : entry.kind === "payment"
                              ? "Payment"
                              : "Adjustment"}
                        </span>{" "}
                        {entry.todoId !== undefined ? (
                          <Link
                            to="/todos/$todoId"
                            params={{ todoId: String(entry.todoId) }}
                            className="underline"
                          >
                            {entry.todoTitle ?? "A todo"}
                          </Link>
                        ) : (
                          entry.note
                        )}
                      </td>
                      <td className="py-1 pr-3">{nameOf(session.members, entry.by)}</td>
                      <td
                        className={`py-1 text-right ${entry.amount < 0 ? "text-destructive" : ""}`}
                      >
                        {money(entry.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

type Change = (run: () => Promise<import("@/lib/wire").Outcome<unknown>>) => Promise<boolean>;

/** A checked-off todo waiting for approval: approve it, or send it back with a reason. */
function Waiting({
  todo,
  members,
  busy,
  change,
}: {
  todo: Todo;
  members: ReturnType<typeof useSession>["members"];
  busy: boolean;
  change: Change;
}) {
  const [sending, setSending] = useState(false);
  const [reason, setReason] = useState("");
  const [expiry, setExpiry] = useState<"new" | "let">("new");
  const [newDate, setNewDate] = useState("");
  const seen = { id: todo.id, seen: todo.version };
  // Sending back after the expire-by date needs a new date, or letting it expire (FR-20).
  const lapsed = todo.expiresOn !== undefined && todo.expiresOn < today();
  return (
    <li aria-label={todo.title} className="grid gap-2 rounded-md border p-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/todos/$todoId"
          params={{ todoId: String(todo.id) }}
          className="font-medium underline"
        >
          {todo.title}
        </Link>
        {todo.reward !== undefined && (
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-900">
            {money(todo.reward)}
          </span>
        )}
        <span className="text-xs text-muted-foreground">
          done by {nameOf(members, todo.doneBy)}
          {todo.doneAt ? `, ${momentLabel(todo.doneAt)}` : ""}
          {todo.expiresOn ? ` · expires after ${dayLabel(todo.expiresOn)}` : ""}
        </span>
        <span className="ml-auto flex gap-1">
          <Button
            size="sm"
            disabled={busy}
            onClick={() => change(() => approveTodo({ data: seen }))}
          >
            Approve
          </Button>
          <Button size="sm" variant="outline" onClick={() => setSending(!sending)}>
            Send back
          </Button>
        </span>
      </div>
      {sending && (
        <form
          aria-label={`Send back ${todo.title}`}
          className="flex flex-wrap items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const back = new SendBack({
              reason,
              letExpire: lapsed && expiry === "let",
              ...(lapsed && expiry === "new" && newDate ? { expiresOn: newDate } : {}),
            });
            if (
              await change(() => sendBackTodo({ data: encode(SendBackInput, { ...seen, back }) }))
            ) {
              setSending(false);
            }
          }}
        >
          <Input
            aria-label="Reason"
            placeholder="Why it isn't done yet"
            className="min-w-56 flex-1"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          {lapsed && (
            <>
              <select
                aria-label="Its expire-by date has passed"
                className="h-8 rounded-md border bg-background px-2 text-sm"
                value={expiry}
                onChange={(e) => setExpiry(e.target.value as "new" | "let")}
              >
                <option value="new">Give a new expire-by date</option>
                <option value="let">Let it expire</option>
              </select>
              {expiry === "new" && (
                <Input
                  aria-label="New expire-by date"
                  type="date"
                  min={today()}
                  className="w-40"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                />
              )}
            </>
          )}
          <Button
            type="submit"
            size="sm"
            disabled={busy || reason.trim() === "" || (lapsed && expiry === "new" && !newDate)}
          >
            Send it back
          </Button>
        </form>
      )}
    </li>
  );
}

/** A manager records a payment or an adjustment for a member (FR-23, 24). */
function RecordEntry({
  memberId,
  busy,
  change,
}: {
  memberId: number;
  busy: boolean;
  change: Change;
}) {
  const [kind, setKind] = useState<"payment" | "adjustment">("payment");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string>();
  return (
    <form
      aria-label="Record a payment or adjustment"
      className="flex flex-wrap items-end gap-2 rounded-lg border p-3 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        const cents = parseMoney(amount);
        if (cents === undefined || cents === 0) {
          setProblem("An amount, such as 5 or -2.50.");
          return;
        }
        setProblem(undefined);
        if (await change(() => recordEntry({ data: { kind, memberId, amount: cents, note } }))) {
          setAmount("");
          setNote("");
        }
      }}
    >
      <select
        aria-label="Kind of entry"
        className="h-8 rounded-md border bg-background px-2 text-sm"
        value={kind}
        onChange={(e) => setKind(e.target.value as typeof kind)}
      >
        <option value="payment">Payment</option>
        <option value="adjustment">Adjustment</option>
      </select>
      <label className="grid gap-1">
        <span>{kind === "payment" ? "Paid ($)" : "Amount ($), negative to lower it"}</span>
        <Input
          aria-label="Amount"
          inputMode="decimal"
          className="w-28"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      <label className="grid min-w-48 flex-1 gap-1">
        <span>Note</span>
        <Input
          aria-label="Entry note"
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <Button type="submit" disabled={busy || amount.trim() === "" || note.trim() === ""}>
        Record
      </Button>
      {problem && (
        <p role="alert" className="w-full text-destructive">
          {problem}
        </p>
      )}
    </form>
  );
}
