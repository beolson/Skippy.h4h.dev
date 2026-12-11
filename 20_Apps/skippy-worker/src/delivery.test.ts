/**
 * The whole chain in memory: WelcomeManager.welcomeLater → DeliveryJob → worker →
 * DeliveryManager (a durable workflow) → MessageAccess. Apps are the only place that may
 * assemble both managers, so the test lives here.
 */
import { DeliveryJob } from "@h4hkit/skippy-delivery-manager-contract";
import { DeliveryManagerWorkflow } from "@h4hkit/skippy-delivery-manager";
import { FormattingEngineLive } from "@h4hkit/skippy-formatting-engine";
import { IdUtilityNanoid } from "@h4hkit/skippy-id-utility";
import { MessageAccessMemory } from "@h4hkit/skippy-message-access-memory";
import { PunctuationEngineLive } from "@h4hkit/skippy-punctuation-engine";
import { Job, QueueUtilityMemory } from "@h4hkit/skippy-service-ifx";
import { WelcomeManager } from "@h4hkit/skippy-welcome-manager-contract";
import { WelcomeManagerLive } from "@h4hkit/skippy-welcome-manager";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { WorkflowEngine } from "effect/workflow";
import { expect, test } from "vite-plus/test";
import { Workers } from "./worker";

const Shared = Layer.mergeAll(
  MessageAccessMemory,
  FormattingEngineLive.pipe(Layer.provide(PunctuationEngineLive)),
  IdUtilityNanoid,
  Job.client(DeliveryJob),
);
const Managers = Layer.mergeAll(WelcomeManagerLive, DeliveryManagerWorkflow).pipe(
  Layer.provideMerge(Shared),
);
const App = Workers.pipe(
  Layer.provideMerge(Managers),
  Layer.provide([QueueUtilityMemory, WorkflowEngine.layerMemory]),
);

test("a slow welcome is delivered in the background, through the job queue", async () => {
  const [created, before, after, seconds] = await Effect.runPromise(
    Effect.gen(function* () {
      const manager = yield* WelcomeManager;
      const welcome = yield* manager.welcomeLater("world");
      const before = (yield* manager.recent())[0]?.status;

      // Advance the test clock past the workflow's durable sleep, a second at a time.
      let after = before;
      let seconds = 0;
      for (; seconds < 30 && after !== "delivered"; seconds++) {
        yield* TestClock.adjust("1 second");
        after = (yield* manager.recent())[0]?.status;
      }
      return [welcome.status, before, after, seconds] as const;
    }).pipe(Effect.provide(App), Effect.provide(TestClock.layer())),
  );

  expect([created, before, after]).toEqual(["pending", "pending", "delivered"]);
  // Delivered once the 5 second durable sleep has passed, not before.
  expect(seconds).toBeGreaterThanOrEqual(5);
  expect(seconds).toBeLessThanOrEqual(7);
});
