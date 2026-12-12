import { DateTime } from "effect";

/**
 * Times in the browser's own zone. Events are stored in UTC; an all-day event runs from midnight
 * UTC on its first day to midnight UTC after its last (the end is exclusive), as providers send
 * them, so its days read the same in every zone.
 */
const pad = (n: number) => String(n).padStart(2, "0");

/** `YYYY-MM-DD` of a local date. */
export const dayKey = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** The Monday on or before a date, at local midnight. */
export const startOfWeek = (date: Date) => {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
};

export const addDays = (date: Date, days: number) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

/** A local `YYYY-MM-DD` as a local Date at midnight. */
export const parseDay = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};

export const toDate = (value: DateTime.Utc) => new Date(DateTime.toEpochMillis(value));

/** For `<input type="datetime-local">`. */
export const toLocalInput = (value: DateTime.Utc) => {
  const d = toDate(value);
  return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** An all-day date for `<input type="date">`: the UTC calendar day. */
export const toDayInput = (value: DateTime.Utc) => toDate(value).toISOString().slice(0, 10);

/** From `<input type="datetime-local">`, read in the browser's zone. */
export const fromLocalInput = (value: string) => new Date(value).toISOString();

/** From `<input type="date">`: midnight UTC that day. */
export const fromDayInput = (value: string) => `${value}T00:00:00.000Z`;

/** The UTC day after a `YYYY-MM-DD`, for an all-day event's exclusive end. */
export const nextDayInput = (value: string) => {
  const d = new Date(`${value}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** The UTC day before, to show an all-day event's last day. */
export const previousDayInput = (value: string) => {
  const d = new Date(`${value}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

/** Does the event fall on this local day? */
export const onDay = (
  event: { readonly start: DateTime.Utc; readonly end: DateTime.Utc; readonly allDay: boolean },
  day: Date,
) => {
  if (event.allDay) {
    const key = dayKey(day);
    return toDayInput(event.start) <= key && key < toDayInput(event.end);
  }
  const from = day.getTime();
  const to = addDays(day, 1).getTime();
  const start = DateTime.toEpochMillis(event.start);
  const end = DateTime.toEpochMillis(event.end);
  // An instant event still shows on its day.
  return start < to && (end > from || (start === end && start >= from));
};

export const timeLabel = (value: DateTime.Utc) =>
  toDate(value).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export const dateTimeLabel = (value: DateTime.Utc) =>
  toDate(value).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
