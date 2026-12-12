import { Manager } from "@h4hkit/service-ifx";
import { QueueUtility } from "@h4hkit/skippy-queue-utility-contract";
import { StartupFailed, StartupManager } from "@h4hkit/skippy-startup-manager-contract";
import { Effect } from "effect";

/**
 * Runs the startup steps in order. The sequence is this manager's volatility: add a step here,
 * where it belongs. Today the only step migrates the job queues' storage. Each ResourceAccess
 * with storage adds a step that calls its `migrate()`, before the queues.
 */
export const StartupManagerLive = Manager.layer(
  StartupManager,
  Effect.gen(function* () {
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
        yield* step("migrate job queues", queues.migrate());
      }),
    };
  }),
);
