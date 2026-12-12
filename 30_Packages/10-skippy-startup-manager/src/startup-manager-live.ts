import { CalendarAccess } from "@h4hkit/skippy-calendar-access-contract";
import { Manager } from "@h4hkit/service-ifx";
import { QueueUtility } from "@h4hkit/skippy-queue-utility-contract";
import { StartupFailed, StartupManager } from "@h4hkit/skippy-startup-manager-contract";
import { UserAccess } from "@h4hkit/skippy-user-access-contract";
import { Effect } from "effect";

/**
 * Runs the startup steps in order. The sequence is this manager's volatility: add a step here,
 * where it belongs. Each ResourceAccess with storage has a step that calls its `migrate()`, before
 * the job queues. UserAccess goes before CalendarAccess, whose tables refer to its members and
 * accounts. CalendarAccess's tables belong to its base class, so any implementation migrates them.
 */
export const StartupManagerLive = Manager.layer(
  StartupManager,
  Effect.gen(function* () {
    const users = yield* UserAccess;
    const calendar = yield* CalendarAccess;
    const queues = yield* QueueUtility;

    const step = (name: string, run: Effect.Effect<void, { readonly message: string }>) =>
      run.pipe(
        Effect.mapError(
          (cause) => new StartupFailed({ step: name, message: cause.message, cause }),
        ),
        Effect.tap(() => Effect.log(`Startup step done: ${name}`)),
        Effect.withSpan(`StartupManager.step ${name}`),
      );

    return {
      start: Effect.fn("StartupManager.start")(function* () {
        yield* step("migrate users", users.migrate());
        yield* step("migrate calendar", calendar.migrate());
        yield* step("migrate job queues", queues.migrate());
      }),
    };
  }),
);
