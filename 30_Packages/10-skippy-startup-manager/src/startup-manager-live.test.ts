import { MessageAccess, MessageAccessError } from "@h4hkit/skippy-message-access-contract";
import { QueueError, QueueUtility, ResourceAccess, Utility } from "@h4hkit/service-ifx";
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

const queueStub = (migrate: Effect.Effect<void, QueueError>) =>
  Utility.succeed(QueueUtility, {
    migrate: () => migrate,
    offer: () => Effect.succeed(""),
    take: () => Effect.never,
  });

const start = (
  access: Layer.Layer<MessageAccess>,
  queues: Layer.Layer<QueueUtility> = queueStub(Effect.void),
) =>
  Effect.runPromise(
    StartupManager.use((m) => Effect.exit(m.start())).pipe(
      Effect.provide(StartupManagerLive.pipe(Layer.provide([access, queues]))),
    ),
  );

test("runs each startup step, in order", async () => {
  const steps: Array<string> = [];
  const exit = await start(
    accessStub(Effect.sync(() => void steps.push("messages"))),
    queueStub(Effect.sync(() => void steps.push("queues"))),
  );
  expect(exit._tag).toBe("Success");
  expect(steps).toEqual(["messages", "queues"]);
});

test("a failed queue migration stops startup", async () => {
  const exit = await start(
    accessStub(Effect.void),
    queueStub(Effect.fail(new QueueError({ message: "no queue table" }))),
  );
  expect(exit).toMatchObject({
    _tag: "Failure",
    cause: { reasons: [{ error: { step: "migrate job queues", message: "no queue table" } }] },
  });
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
