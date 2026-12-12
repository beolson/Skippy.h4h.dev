import { QueueError, QueueUtility } from "@h4hkit/skippy-queue-utility-contract";
import { Utility } from "@h4hkit/service-ifx";
import { StartupManager } from "@h4hkit/skippy-startup-manager-contract";
import { Effect, Layer } from "effect";
import { expect, test } from "vite-plus/test";
import { StartupManagerLive } from "./startup-manager-live";

// A stand-in for the queue implementations, which this package must not depend on.
const queueStub = (migrate: Effect.Effect<void, QueueError>) =>
  Utility.succeed(QueueUtility, {
    migrate: () => migrate,
    offer: () => Effect.succeed(""),
    take: () => Effect.never,
  });

const start = (queues: Layer.Layer<QueueUtility>) =>
  Effect.runPromise(
    StartupManager.use((m) => Effect.exit(m.start())).pipe(
      Effect.provide(StartupManagerLive.pipe(Layer.provide(queues))),
    ),
  );

test("migrates the job queues", async () => {
  const steps: Array<string> = [];
  const exit = await start(queueStub(Effect.sync(() => void steps.push("queues"))));
  expect(exit._tag).toBe("Success");
  expect(steps).toEqual(["queues"]);
});

test("a failed step stops startup, and says which step failed", async () => {
  const exit = await start(queueStub(Effect.fail(new QueueError({ message: "no queue table" }))));
  expect(exit).toMatchObject({
    _tag: "Failure",
    cause: {
      reasons: [
        { error: { _tag: "StartupFailed", step: "migrate job queues", message: "no queue table" } },
      ],
    },
  });
});
