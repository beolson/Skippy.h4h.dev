import { CalendarAccessProviderApple } from "@h4hkit/skippy-calendar-access-apple";
import { CalendarAccessProvider } from "@h4hkit/skippy-calendar-access-contract";
import { CalendarAccessProviderGoogle } from "@h4hkit/skippy-calendar-access-google";
import { CalendarAccessSchedulePostgres } from "@h4hkit/skippy-calendar-access-postgres";
import {
  IntegrationManagerCleanupLive,
  IntegrationManagerSyncLive,
} from "@h4hkit/skippy-integration-manager";
import {
  IntegrationManagerCleanup,
  IntegrationManagerSync,
  RemoveAccountJob,
  RemoveMemberJob,
  SyncAccountJob,
  SyncRequest,
} from "@h4hkit/skippy-integration-manager-contract";
import { Client, Job, Strategy } from "@h4hkit/service-ifx";
import {
  UserAccessAccountsPostgres,
  UserAccessCredentialsPostgres,
} from "@h4hkit/skippy-user-access-postgres";
import { DateTime, Effect, Layer, Schedule } from "effect";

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
  IntegrationManagerSyncLive,
  IntegrationManagerCleanupLive,
).pipe(Layer.provide([UserAccessAccountsPostgres, UserAccessCredentialsPostgres, Calendar]));

/**
 * Is any syncing due? Every minute, IntegrationManager starts the syncs that are. A failed sweep
 * is logged, and the next minute tries again.
 */
const Sweep = Layer.effectDiscard(
  Effect.forkScoped(
    Client.call(
      Effect.gen(function* () {
        const tick = yield* DateTime.now;
        const { started } = yield* IntegrationManagerSync.use((m) => m.sweep(tick));
        if (started > 0) yield* Effect.logInfo(`Sweep started ${started} sync(s)`);
      }).pipe(
        Effect.catchCause((cause) => Effect.logWarning("The sweep failed", cause)),
        Effect.repeat(Schedule.spaced("1 minute")),
      ),
    ),
  ),
);

/**
 * The job workers, and the sweep. Each is a client of IntegrationManager, so it may call only
 * managers.
 */
export const Workers = Layer.mergeAll(
  // Sync now, and the first sync after calendars are chosen: one sync, waited for.
  Job.worker(SyncAccountJob, ({ accountId, requestedAt }) =>
    IntegrationManagerSync.use((m) => m.sync(new SyncRequest({ accountId, dueAt: requestedAt }))),
  ),
  // After an unlink: the account's calendar data, then the account.
  Job.worker(RemoveAccountJob, ({ accountId }) =>
    IntegrationManagerCleanup.use((m) => m.removeAccount(accountId)),
  ),
  // After a member is removed with their events: their accounts' data, then their tags.
  Job.worker(RemoveMemberJob, ({ memberId }) =>
    IntegrationManagerCleanup.use((m) => m.removeMember(memberId)),
  ),
  Sweep,
);
