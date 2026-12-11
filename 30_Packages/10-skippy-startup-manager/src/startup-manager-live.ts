import { MessageAccess } from "@h4hkit/skippy-message-access-contract";
import { Manager } from "@h4hkit/skippy-service-ifx";
import { StartupFailed, StartupManager } from "@h4hkit/skippy-startup-manager-contract";
import { Effect } from "effect";

/**
 * Runs the startup steps in order. The sequence is this manager's volatility: add a step here,
 * where it belongs. Today the only steps are migrations, one per ResourceAccess with storage.
 */
export const StartupManagerLive = Manager.layer(
  StartupManager,
  Effect.gen(function* () {
    const messages = yield* MessageAccess;

    const step = (name: string, run: Effect.Effect<void, { readonly message: string }>) =>
      run.pipe(
        Effect.mapError((cause) => new StartupFailed({ step: name, message: cause.message })),
        Effect.tap(() => Effect.log(`Startup step done: ${name}`)),
        Effect.withSpan(`StartupManager.step ${name}`),
      );

    return {
      start: Effect.fn("StartupManager.start")(function* () {
        yield* step("migrate messages", messages.migrate());
      }),
    };
  }),
);
