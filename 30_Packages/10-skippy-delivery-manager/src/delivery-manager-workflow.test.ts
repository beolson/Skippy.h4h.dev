import { DeliveryManager } from "@h4hkit/skippy-delivery-manager-contract";
import { MessageAccess } from "@h4hkit/skippy-message-access-contract";
import { ResourceAccess } from "@h4hkit/skippy-service-ifx";
import { Effect, Fiber, Layer, Ref } from "effect";
import { TestClock } from "effect/testing";
import { WorkflowEngine } from "effect/workflow";
import { expect, test } from "vite-plus/test";
import { DeliveryManagerWorkflow } from "./delivery-manager-workflow";

// A stand-in for the message-access packages, which this package must not depend on.
const delivered = Ref.makeUnsafe<ReadonlyArray<string>>([]);
const MessageAccessStub = ResourceAccess.succeed(MessageAccess, {
  migrate: () => Effect.void,
  store: () => Effect.void,
  markDelivered: (id) => Ref.update(delivered, (ids) => [...ids, id]),
  listRecent: () => Effect.succeed([]),
});

test("delivers after the durable delay, not before", async () => {
  const seconds = await Effect.runPromise(
    Effect.gen(function* () {
      const manager = yield* DeliveryManager;
      const fiber = yield* Effect.forkChild(manager.deliver("m-1"));
      // Step the test clock a second at a time until the message is delivered.
      let seconds = 0;
      while ((yield* Ref.get(delivered)).length === 0 && seconds < 30) {
        yield* TestClock.adjust("1 second");
        seconds++;
      }
      yield* Fiber.join(fiber);
      return seconds;
    }).pipe(
      Effect.provide(
        DeliveryManagerWorkflow.pipe(
          Layer.provide([MessageAccessStub, WorkflowEngine.layerMemory]),
        ),
      ),
      Effect.provide(TestClock.layer()),
    ),
  );
  expect(await Effect.runPromise(Ref.get(delivered))).toEqual(["m-1"]);
  expect(seconds).toBeGreaterThanOrEqual(5);
  expect(seconds).toBeLessThanOrEqual(6);
});
