import { MessageAccess } from "@h4hkit/skippy-message-access-contract";
import { Manager, QueueUtility } from "@h4hkit/service-ifx";
import { StartupFailed, StartupManager } from "@h4hkit/skippy-startup-manager-contract";
import { Effect } from "effect";

/**
 * Runs the startup steps in order. The sequence is this manager's volatility: add a step here,
 * where it belongs. Today the steps are migrations: one per ResourceAccess with storage, then the
 * job queues' storage.
 */
export const StartupManagerLive = Manager.layer(
  StartupManager,
  Effect.gen(function* () {
    const messages = yield* MessageAccess;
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
        yield* step("migrate messages", messages.migrate());
        yield* step("migrate job queues", queues.migrate());
      }),
    };
  }),
);
