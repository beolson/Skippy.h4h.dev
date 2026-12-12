import { ResourceAccess } from "@h4hkit/service-ifx";
import { CalendarAccessBase } from "@h4hkit/skippy-calendar-access-base";
import { CalendarAccess } from "@h4hkit/skippy-calendar-access-contract";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { Effect } from "effect";
import { type CalDav, type CalDavObject, makeCalDav } from "./caldav";
import { parseEvent, splitOccurrences } from "./icalendar";

/** `#RRGGBBAA`, as iCloud gives it, to `#RRGGBB`. */
const trimColor = (color: string | undefined) => {
  if (color === undefined) return undefined;
  const value = color.trim();
  return /^#[0-9a-f]{8}$/i.test(value) ? value.slice(0, 7) : value === "" ? undefined : value;
};

/** iCloud Calendar over CalDAV, with recurring events expanded by the server. */
export class AppleCalendar extends CalendarAccessBase {
  protected readonly provider = "apple" as const;

  constructor(
    db: EffectPgDatabase,
    private readonly caldav: CalDav,
  ) {
    super(db);
  }

  protected listCalendars(login: CalendarAccessBase.Login) {
    return this.caldav.calendars(login).pipe(
      Effect.map((calendars) =>
        calendars
          .filter((c) => c.components.length === 0 || c.components.includes("VEVENT"))
          .map((c): CalendarAccessBase.ProviderCalendar => {
            const color = trimColor(c.color);
            return {
              providerCalendarId: c.url,
              name: c.displayName?.trim() || "Calendar",
              ...(color === undefined ? {} : { color }),
            };
          }),
      ),
    );
  }

  protected fetchChanges(request: CalendarAccessBase.FetchRequest) {
    const { caldav } = this;
    const split = (objects: ReadonlyArray<CalDavObject>) =>
      objects.flatMap((o) => splitOccurrences(o.href, o.data, request.from, request.to));

    /** The whole window, and the token to sync from next time, taken first so nothing is missed. */
    const full = Effect.gen(function* () {
      const cursor = yield* caldav.syncToken(request, request.providerCalendarId);
      const objects = yield* caldav.query(
        request,
        request.providerCalendarId,
        request.from,
        request.to,
      );
      return {
        full: true,
        cursor,
        changes: split(objects),
      } satisfies CalendarAccessBase.FetchResult;
    });

    const { cursor } = request;
    if (cursor === undefined) return full;
    return Effect.gen(function* () {
      const report = yield* caldav.sync(request, request.providerCalendarId, cursor);
      if (report._tag === "invalidToken") return yield* full;
      const objects =
        report.changed.length === 0
          ? []
          : yield* caldav.multiget(
              request,
              request.providerCalendarId,
              report.changed,
              request.from,
              request.to,
            );
      const changes: ReadonlyArray<CalendarAccessBase.RawChange> = [
        ...report.removed.map((href): CalendarAccessBase.RawChange => ({
          providerEventId: href,
          change: "removed",
        })),
        ...split(objects),
      ];
      return {
        full: false,
        cursor: report.token ?? cursor,
        changes,
      } satisfies CalendarAccessBase.FetchResult;
    });
  }

  protected parse(row: CalendarAccessBase.LandingRow) {
    return parseEvent(row);
  }
}

export const CalendarAccessApple = ResourceAccess.layer(
  CalendarAccess,
  Effect.gen(function* () {
    const { drizzle: db } = yield* DatabaseUtility;
    return new AppleCalendar(db, makeCalDav());
  }),
);
