import type { Member } from "@h4hkit/skippy-account-manager-contract";
import type { Repeat, Todo } from "@h4hkit/skippy-todo-manager-contract";
import type { Outcome } from "@/lib/wire";
import { unsaved } from "@/lib/kitchen";

/** "$5.00", or "-$2.50", for an amount in cents. */
export const money = (cents: number) =>
  `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;

/** Cents from what a member typed, such as "5" or "2.50"; undefined when it isn't an amount. */
export const parseMoney = (text: string): number | undefined => {
  const value = text.trim().replace(/^\$/, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(value)) return undefined;
  return Math.round(Number(value) * 100);
};

export const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Every Mon and Thu", "Every 2 weeks", "3 days after it's done". */
export const repeatLabel = (repeat: Repeat) => {
  const n = repeat.every;
  switch (repeat.kind) {
    case "weekdays":
      return `Every ${repeat.weekdays.map((day) => weekdayNames[day]).join(", ")}`;
    case "weeks":
      return n === 1 ? "Every week" : `Every ${n} weeks`;
    case "monthly":
      return n === 1 ? "Every month" : `Every ${n} months`;
    case "yearly":
      return n === 1 ? "Every year" : `Every ${n} years`;
    case "after_done":
      return `${n} day${n === 1 ? "" : "s"} after it's done`;
  }
};

const isManager = (me: Member) => me.role === "manager";

/** Mirrors the manager's rules, to offer only what the member may do; the server checks again. */
export const mayChange = (me: Member, todo: Todo) =>
  todo.hold === "own"
    ? todo.holderId === me.id
    : todo.hold === "assigned"
      ? isManager(me)
      : isManager(me) || (todo.holderId === undefined && todo.createdBy === me.id);

export const mayDo = (me: Member, todo: Todo) => todo.holderId === me.id;

/**
 * Makes a change through a server function: its message if it was refused or couldn't be saved,
 * nothing when it was done, and whether the server answered at all. The page shows a change only
 * once it is saved (FR-7).
 */
export const attempt = async (
  change: () => Promise<Outcome<unknown>>,
): Promise<{ message?: string; tag?: string; reached: boolean }> => {
  try {
    const outcome = await change();
    return outcome.ok
      ? { reached: true }
      : { message: outcome.message, tag: outcome.tag, reached: true };
  } catch {
    return { message: unsaved, reached: false };
  }
};
