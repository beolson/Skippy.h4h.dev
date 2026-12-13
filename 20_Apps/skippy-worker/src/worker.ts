import { CalendarAccessApple } from "@h4hkit/skippy-calendar-access-apple";
import { CalendarAccess } from "@h4hkit/skippy-calendar-access-contract";
import { CalendarAccessGoogle } from "@h4hkit/skippy-calendar-access-google";
import { IntegrationManagerLive } from "@h4hkit/skippy-integration-manager";
import {
  IntegrationManager,
  RemoveAccountJob,
  RemoveMemberJob,
  SyncAccountJob,
  SyncRequest,
} from "@h4hkit/skippy-integration-manager-contract";
import { Client, Job, Strategy } from "@h4hkit/service-ifx";
import { UserAccessPostgres } from "@h4hkit/skippy-user-access-postgres";
import { DateTime, Effect, Layer, Schedule } from "effect";

/** CalendarAccess, chosen per account by its provider; the default for what they all share. */
const Calendar = Strategy.layer(
  CalendarAccess,
  { google: CalendarAccessGoogle, apple: CalendarAccessApple },
  { default: "google" },
);

/** The managers this worker runs, with the implementations it chooses for their dependencies. */
export const Managers = IntegrationManagerLive.pipe(Layer.provide([UserAccessPostgres, Calendar]));

/**
 * Is any syncing due? Every minute, IntegrationManager starts the syncs that are. A failed sweep
 * is logged, and the next minute tries again.
 */
const Sweep = Layer.effectDiscard(
  Effect.forkScoped(
    Client.call(
      Effect.gen(function* () {
        const tick = yield* DateTime.now;
        const { started } = yield* IntegrationManager.use((m) => m.sweep(tick));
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
    IntegrationManager.use((m) => m.sync(new SyncRequest({ accountId, dueAt: requestedAt }))),
  ),
  // After an unlink: the account's calendar data, then the account.
  Job.worker(RemoveAccountJob, ({ accountId }) =>
    IntegrationManager.use((m) => m.removeAccount(accountId)),
  ),
  // After a member is removed with their events: their accounts' data, then their tags.
  Job.worker(RemoveMemberJob, ({ memberId }) =>
    IntegrationManager.use((m) => m.removeMember(memberId)),
  ),
  Sweep,
);
