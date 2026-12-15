import type { CalendarAccessProviderBase } from "@h4hkit/skippy-calendar-access-postgres";
import { DateTime } from "effect";
import ICAL from "ical.js";

/**
 * iCalendar, through `ical.js`: splitting what CalDAV returns into one change per occurrence, and
 * reading one occurrence back as an event.
 */

type Component = InstanceType<typeof ICAL.Component>;
type Time = InstanceType<typeof ICAL.Time>;
type Property = InstanceType<typeof ICAL.Property>;

const DAY = 86_400_000;
/** A runaway RRULE stops here when the server didn't expand it. */
const MAX_OCCURRENCES = 2_000;

const parseCalendar = (data: string): Component => {
  const component = new ICAL.Component(ICAL.parse(data));
  if (component.name !== "vcalendar")
    throw new Error(`expected a VCALENDAR, got ${component.name}`);
  return component;
};

/** The UTC offset of an IANA zone at a UTC instant, in ms, or undefined for an unknown zone. */
const zoneOffset = (zone: string, at: number): number | undefined => {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(at));
    const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const local = Date.UTC(
      part("year"),
      part("month") - 1,
      part("day"),
      part("hour"),
      part("minute"),
      part("second"),
    );
    return local - Math.floor(at / 1000) * 1000;
  } catch {
    return undefined;
  }
};

/**
 * A date-time as a UTC instant. A TZID with a VTIMEZONE in the payload converts through it; one
 * without (a non-compliant file) through the IANA zone of that name; a floating time is read as UTC.
 */
const instant = (time: Time, tzid: string | undefined): number => {
  if (time.zone !== ICAL.Timezone.localTimezone) return time.toJSDate().getTime();
  const wall = Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second);
  if (tzid === undefined) return wall;
  const guess = zoneOffset(tzid, wall);
  if (guess === undefined) return wall;
  return wall - (zoneOffset(tzid, wall - guess) ?? guess);
};

const tzidOf = (property: Property | null): string | undefined => {
  const tzid = property?.getParameter("tzid");
  return typeof tzid === "string" ? tzid : undefined;
};

const midnight = (time: Time) => Date.UTC(time.year, time.month - 1, time.day);

const two = (n: number) => String(n).padStart(2, "0");

/** A RECURRENCE-ID in UTC basic format (`20261212T150000Z`), or the date (`20261212`). */
const recurrenceKey = (time: Time, tzid: string | undefined): string => {
  if (time.isDate) return `${time.year}${two(time.month)}${two(time.day)}`;
  return `${new Date(instant(time, tzid)).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
};

const timeValue = (component: Component, name: string): Time | undefined => {
  const value = component.getFirstPropertyValue(name);
  return value instanceof ICAL.Time ? value : undefined;
};

/** A VCALENDAR with the original's properties and time zones, around one VEVENT. */
const wrap = (calendar: Component, event: ReadonlyArray<unknown>): string => {
  const [, properties, components] = calendar.jCal as [
    string,
    Array<unknown>,
    Array<Array<unknown>>,
  ];
  const zones = components.filter((c) => c[0] === "vtimezone");
  return new ICAL.Component(["vcalendar", properties, [...zones, event]]).toString();
};

/**
 * The occurrences of a recurring event the server sent unexpanded (no `<C:expand>` support), in
 * the window, as VEVENTs with their RECURRENCE-ID. Overridden instances are used as they are.
 */
const expandLocally = (
  master: Component,
  overrides: ReadonlyArray<Component>,
  from: number,
  to: number,
): ReadonlyArray<Component> => {
  const event = new ICAL.Event(master, { exceptions: [...overrides] });
  const tzid = tzidOf(master.getFirstProperty("dtstart"));
  const iterator = event.iterator();
  const occurrences: Array<Component> = [];
  for (
    let i = 0, next = iterator.next();
    next && i < MAX_OCCURRENCES;
    i++, next = iterator.next()
  ) {
    if (instant(next, tzid) >= to) break;
    const details = event.getOccurrenceDetails(next);
    const start = instant(
      details.startDate,
      tzidOf(details.item.component.getFirstProperty("dtstart")),
    );
    const end = Math.max(
      start,
      instant(details.endDate, tzidOf(details.item.component.getFirstProperty("dtend"))),
    );
    if (end <= from && !(end === start && start >= from)) continue;
    if (start >= to) continue;
    if (details.item !== event) {
      occurrences.push(details.item.component);
      continue;
    }
    const copy = new ICAL.Component(structuredClone(master.jCal));
    for (const name of ["rrule", "rdate", "exdate", "exrule"]) copy.removeAllProperties(name);
    const occurrence = new ICAL.Event(copy);
    occurrence.startDate = details.startDate;
    occurrence.endDate = details.endDate;
    occurrence.recurrenceId = details.recurrenceId;
    occurrences.push(copy);
  }
  return occurrences;
};

/**
 * One fetched resource as raw changes, one per occurrence. A non-recurring event is one upsert of
 * the text as the server sent it, with the href as its id. A recurring one is an upsert per
 * occurrence (`href#RECURRENCE-ID`), plus a removal of the href, so the occurrences that are no
 * longer there go; those upserted in the same batch stay. A resource with no event in the window
 * is a removal. Text that can't be read is one upsert, which `parse` reports as unparseable.
 */
export const splitOccurrences = (
  href: string,
  data: string,
  from: DateTime.Utc,
  to: DateTime.Utc,
): ReadonlyArray<CalendarAccessProviderBase.RawChange> => {
  let calendar: Component;
  try {
    calendar = parseCalendar(data);
  } catch {
    return [{ providerEventId: href, change: "upserted", payload: data }];
  }
  const events = calendar.getAllSubcomponents("vevent");
  const removal: CalendarAccessProviderBase.RawChange = {
    providerEventId: href,
    change: "removed",
  };
  if (events.length === 0) return [removal];

  const master = events.find(
    (e) => !e.hasProperty("recurrence-id") && (e.hasProperty("rrule") || e.hasProperty("rdate")),
  );
  const occurrences =
    master === undefined
      ? events
      : expandLocally(
          master,
          events.filter((e) => e.hasProperty("recurrence-id")),
          DateTime.toEpochMillis(from),
          DateTime.toEpochMillis(to),
        );
  const recurring = master !== undefined || occurrences.some((e) => e.hasProperty("recurrence-id"));
  if (!recurring) return [{ providerEventId: href, change: "upserted", payload: data }];

  return [
    removal,
    ...occurrences.map((event): CalendarAccessProviderBase.RawChange => {
      const id = timeValue(event, "recurrence-id");
      return {
        providerEventId:
          id === undefined
            ? href
            : `${href}#${recurrenceKey(id, tzidOf(event.getFirstProperty("recurrence-id")))}`,
        change: "upserted",
        payload: wrap(calendar, event.jCal),
      };
    }),
  ];
};

const unparseable = (reason: string): CalendarAccessProviderBase.Parsed => ({
  _tag: "unparseable",
  reason,
});

const nonEmpty = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

/** One landing row's VEVENT as a provider-neutral event. Never throws. */
export const parseEvent = (
  row: CalendarAccessProviderBase.LandingRow,
): CalendarAccessProviderBase.Parsed => {
  try {
    const calendar = parseCalendar(row.payload);
    const vevent = calendar.getFirstSubcomponent("vevent");
    if (vevent === null) return unparseable("no VEVENT");
    const status = vevent.getFirstPropertyValue("status");
    if (typeof status === "string" && status.toUpperCase() === "CANCELLED")
      return { _tag: "cancelled" };

    const dtstart = timeValue(vevent, "dtstart");
    if (dtstart === undefined) return unparseable("no DTSTART");
    const event = new ICAL.Event(vevent);
    const dtend = event.endDate;
    const allDay = dtstart.isDate;
    let start: number;
    let end: number;
    if (allDay) {
      start = midnight(dtstart);
      end = midnight(dtend);
      if (end <= start) end = start + DAY;
    } else {
      const startTzid = tzidOf(vevent.getFirstProperty("dtstart"));
      start = instant(dtstart, startTzid);
      end = instant(dtend, tzidOf(vevent.getFirstProperty("dtend")) ?? startTzid);
      if (end < start) end = start;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end))
      return unparseable("invalid DTSTART or DTEND");

    // The member is the attendee whose address is their login: as `mailto:<login>`, or, as iCloud
    // writes invitations, a principal path with the address in the EMAIL parameter.
    const login = row.login.toLowerCase();
    const isMe = (attendee: ICAL.Property) => {
      const address = attendee.getFirstValue();
      const email = attendee.getParameter("email");
      return (
        (typeof address === "string" && address.toLowerCase() === `mailto:${login}`) ||
        (typeof email === "string" && email.toLowerCase() === login)
      );
    };
    const declined = vevent.getAllProperties("attendee").some((attendee) => {
      const partstat = attendee.getParameter("partstat");
      return (
        isMe(attendee) && typeof partstat === "string" && partstat.toUpperCase() === "DECLINED"
      );
    });
    const location = nonEmpty(vevent.getFirstPropertyValue("location"));
    const notes = nonEmpty(vevent.getFirstPropertyValue("description"));
    return {
      _tag: "event",
      title: nonEmpty(vevent.getFirstPropertyValue("summary")) ?? "(No title)",
      start: DateTime.makeUnsafe(start),
      end: DateTime.makeUnsafe(end),
      allDay,
      ...(location === undefined ? {} : { location }),
      ...(notes === undefined ? {} : { notes }),
      declined,
    };
  } catch (error) {
    return unparseable(error instanceof Error ? error.message : String(error));
  }
};
