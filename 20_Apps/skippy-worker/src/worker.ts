import { CalendarAccessProviderApple } from "@h4hkit/skippy-calendar-access-apple";
import { CalendarAccessProvider } from "@h4hkit/skippy-calendar-access-contract";
import { CalendarAccessProviderGoogle } from "@h4hkit/skippy-calendar-access-google";
import { CalendarAccessSchedulePostgres } from "@h4hkit/skippy-calendar-access-postgres";
import { CalendarManagerSyncLive } from "@h4hkit/skippy-calendar-manager";
import { CalendarManagerSync, SyncCalendarsJob } from "@h4hkit/skippy-calendar-manager-contract";
import { Client, Job, Strategy } from "@h4hkit/service-ifx";
import { StorageUtilityS3 } from "@h4hkit/skippy-storage-utility-s3";
import { TodoAccessTodosPostgres } from "@h4hkit/skippy-todo-access-postgres";
import { TodoManagerRepeatsLive } from "@h4hkit/skippy-todo-manager";
import { TodoManagerRepeats } from "@h4hkit/skippy-todo-manager-contract";
import {
  UserAccessAccountsPostgres,
  UserAccessCredentialsPostgres,
} from "@h4hkit/skippy-user-access-postgres";
import { Effect, Layer, Schedule } from "effect";

/** The calendar module's services the sync needs: the provider's side, chosen per account, and the schedule. */
const Calendar = Layer.mergeAll(
  Strategy.layer(CalendarAccessProvider, {
    google: CalendarAccessProviderGoogle,
    apple: CalendarAccessProviderApple,
  }),
  CalendarAccessSchedulePostgres,
);

/** The managers this worker runs, with the implementations it chooses for their dependencies. */
export const Managers = Layer.mergeAll(
  CalendarManagerSyncLive.pipe(
    Layer.provide([UserAccessAccountsPostgres, UserAccessCredentialsPostgres, Calendar]),
  ),
  // Recurring todos; the todos service also keeps photos, so it needs the bucket.
  TodoManagerRepeatsLive.pipe(
    Layer.provide(TodoAccessTodosPostgres),
    Layer.provide(StorageUtilityS3),
  ),
);

/**
 * Every minute, CalendarManager syncs the accounts that are due, and TodoManager makes the
 * recurring todos that are due to appear. A failure is logged, and the next minute tries again.
 */
const Timer = Layer.effectDiscard(
  Effect.forkScoped(
    Client.call(
      Effect.all(
        [
          Effect.gen(function* () {
            const { started } = yield* CalendarManagerSync.use((m) => m.sync());
            if (started > 0) yield* Effect.logInfo(`Started ${started} sync(s)`);
          }).pipe(
            Effect.catchCause((cause) => Effect.logWarning("The due syncs weren't started", cause)),
          ),
          Effect.gen(function* () {
            const { created, missed } = yield* TodoManagerRepeats.use((m) => m.advance());
            if (created + missed > 0) {
              yield* Effect.logInfo(`Made ${created} recurring todo(s), ${missed} missed`);
            }
          }).pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("The recurring todos weren't advanced", cause),
            ),
          ),
        ],
        { discard: true },
      ).pipe(Effect.repeat(Schedule.spaced("1 minute"))),
    ),
  ),
);

/** The job worker and the timer. Each is a client, so it may call only managers. */
export const Workers = Layer.mergeAll(
  // Sync now, the first sync after calendars are chosen, and a reconnected account.
  Job.worker(SyncCalendarsJob, () => CalendarManagerSync.use((m) => m.sync())),
  Timer,
);
