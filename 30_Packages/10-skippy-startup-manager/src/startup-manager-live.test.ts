import { MessageAccess, MessageAccessError } from "@h4hkit/skippy-message-access-contract";
import { ResourceAccess } from "@h4hkit/skippy-service-ifx";
import { StartupManager } from "@h4hkit/skippy-startup-manager-contract";
import { Effect, Layer } from "effect";
import { expect, test } from "vite-plus/test";
import { StartupManagerLive } from "./startup-manager-live";

// A stand-in for the message-access packages, which this package must not depend on.
const accessStub = (migrate: Effect.Effect<void, MessageAccessError>) =>
  ResourceAccess.succeed(MessageAccess, {
    migrate: () => migrate,
    store: () => Effect.void,
    markDelivered: () => Effect.void,
    listRecent: () => Effect.succeed([]),
  });

const start = (access: Layer.Layer<MessageAccess>) =>
  Effect.runPromise(
    StartupManager.use((m) => Effect.exit(m.start())).pipe(
      Effect.provide(StartupManagerLive.pipe(Layer.provide(access))),
    ),
  );

test("runs each startup step", async () => {
  let migrated = false;
  const exit = await start(accessStub(Effect.sync(() => void (migrated = true))));
  expect(exit._tag).toBe("Success");
  expect(migrated).toBe(true);
});

test("reports which step failed", async () => {
  const exit = await start(accessStub(Effect.fail(new MessageAccessError({ message: "boom" }))));
  expect(exit).toMatchObject({
    _tag: "Failure",
    cause: {
      reasons: [{ error: { _tag: "StartupFailed", step: "migrate messages", message: "boom" } }],
    },
  });
});
