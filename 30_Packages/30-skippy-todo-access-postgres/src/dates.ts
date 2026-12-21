/**
 * Calendar days and repeat rules (FR-28), on `YYYY-MM-DD` strings. Pure, so the rules can be
 * tested without a database. Private to the package.
 */
import type { LocalDate, RepeatKind } from "@h4hkit/skippy-todo-access-contract";

const parse = (day: LocalDate) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
};
const format = (date: Date): LocalDate => date.toISOString().slice(0, 10);

export const addDays = (day: LocalDate, days: number): LocalDate => {
  const date = parse(day);
  date.setUTCDate(date.getUTCDate() + days);
  return format(date);
};

/** 0 for Sunday to 6 for Saturday. */
export const weekdayOf = (day: LocalDate) => parse(day).getUTCDay();

/** The day `months` after `anchor`, on the anchor's day of the month, or the month's last day. */
export const addMonths = (anchor: LocalDate, months: number): LocalDate => {
  const start = parse(anchor);
  const target = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(start.getUTCDate(), lastDay));
  return format(target);
};

/** Weekdays as stored: a bit each, 1 for Sunday to 64 for Saturday. */
export const toBits = (weekdays: ReadonlyArray<number>) =>
  [...new Set(weekdays)].reduce((bits, day) => bits | (1 << day), 0);
export const fromBits = (bits: number | null): ReadonlyArray<number> =>
  [0, 1, 2, 3, 4, 5, 6].filter((day) => ((bits ?? 0) & (1 << day)) !== 0);

export interface Rule {
  readonly kind: RepeatKind;
  readonly weekdays: ReadonlyArray<number>;
  readonly every: number;
}

/** The first occurrence on or after `anchor`: on one of the chosen weekdays, for weekdays. */
export const firstOn = (rule: Rule, anchor: LocalDate): LocalDate => {
  if (rule.kind !== "weekdays" || rule.weekdays.length === 0) return anchor;
  let day = anchor;
  while (!rule.weekdays.includes(weekdayOf(day))) day = addDays(day, 1);
  return day;
};

/**
 * The next occurrence after `after`, counted from `anchor`, the first one, so a monthly todo on
 * the 31st comes back to the 31st after a short month. None for one that repeats after done: its
 * next date comes from when it is done.
 */
export const nextAfter = (
  rule: Rule,
  anchor: LocalDate,
  after: LocalDate,
): LocalDate | undefined => {
  const every = Math.max(1, rule.every);
  switch (rule.kind) {
    case "after_done":
      return undefined;
    case "weekdays": {
      const days = rule.weekdays.length === 0 ? [weekdayOf(anchor)] : rule.weekdays;
      let day = addDays(after, 1);
      while (!days.includes(weekdayOf(day))) day = addDays(day, 1);
      return day;
    }
    case "weeks": {
      const gap = 7 * every;
      const passed = Math.floor((parse(after).getTime() - parse(anchor).getTime()) / 86_400_000);
      const steps = passed < 0 ? 0 : Math.floor(passed / gap) + 1;
      return addDays(anchor, steps * gap);
    }
    case "monthly":
    case "yearly": {
      const months = rule.kind === "monthly" ? every : 12 * every;
      let step = 1;
      let day = addMonths(anchor, months);
      while (day <= after) day = addMonths(anchor, months * ++step);
      return day;
    }
  }
};

/** The shortest time between two occurrences, in days: the most days ahead one may appear (FR-29). */
export const intervalDays = (rule: Rule): number => {
  const every = Math.max(1, rule.every);
  switch (rule.kind) {
    case "after_done":
      return every;
    case "weeks":
      return 7 * every;
    case "monthly":
      return 28 * every;
    case "yearly":
      return 365 * every;
    case "weekdays": {
      const days = [...new Set(rule.weekdays)].sort((a, b) => a - b);
      if (days.length <= 1) return 7;
      return Math.min(
        ...days.map((day, index) => {
          const next = days[(index + 1) % days.length] ?? day;
          return (next - day + 7) % 7 || 7;
        }),
      );
    }
  }
};
