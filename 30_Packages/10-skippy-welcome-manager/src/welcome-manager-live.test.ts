import { DeliveryJob } from "@h4hkit/skippy-delivery-manager-contract";
import { FormattingEngine, FormattingError } from "@h4hkit/skippy-formatting-engine-contract";
import { IdUtility } from "@h4hkit/skippy-id-utility-contract";
import {
  MessageAccess,
  MessageAccessError,
  type MessageRecord,
} from "@h4hkit/skippy-message-access-contract";
import { PunctuationEngine } from "@h4hkit/skippy-punctuation-engine-contract";
import { Engine, Job, QueueUtilityMemory, ResourceAccess, Utility } from "@h4hkit/service-ifx";
import { WelcomeManager } from "@h4hkit/skippy-welcome-manager-contract";
import { Effect, Layer, Ref } from "effect";
import { expect, test } from "vite-plus/test";
import { WelcomeManagerLive } from "./welcome-manager-live";

// Stand-ins for the implementation packages, which this package must not depend on.
const FormattingStub = Engine.succeed(FormattingEngine, {
  format: (name) =>
    name.trim() === ""
      ? Effect.fail(new FormattingError({ name, reason: "The name is blank." }))
      : Effect.succeed(`Hello, ${name}`),
});
const PunctuationStub = Engine.succeed(PunctuationEngine, {
  punctuate: (sentence) => Effect.succeed(`${sentence}!`),
});
const IdStub = Utility.layer(
  IdUtility,
  Effect.map(Ref.make(0), (count) => ({
    next: () =>
      Effect.map(
        Ref.updateAndGet(count, (n) => n + 1),
        (n) => `id-${n}`,
      ),
  })),
);
const MessageAccessStub = ResourceAccess.layer(
  MessageAccess,
  Effect.map(Ref.make<ReadonlyArray<MessageRecord>>([]), (store) => ({
    migrate: () => Effect.void,
    store: (message: MessageRecord) => Ref.update(store, (all) => [message, ...all]),
    markDelivered: () => Effect.void,
    listRecent: (limit: number) => Effect.map(Ref.get(store), (all) => all.slice(0, limit)),
  })),
);

/** Records queued deliveries, standing in for the worker that would run them. */
const queued = Ref.makeUnsafe<ReadonlyArray<string>>([]);
const RecordingWorker = Job.worker(DeliveryJob, ({ messageId }) =>
  Ref.update(queued, (ids) => [...ids, messageId]),
);

const layer = Layer.mergeAll(WelcomeManagerLive, RecordingWorker).pipe(
  Layer.provide([
    FormattingStub,
    PunctuationStub,
    IdStub,
    MessageAccessStub,
    Job.client(DeliveryJob),
  ]),
  Layer.provide(QueueUtilityMemory),
);
const run = <A, E>(f: (manager: WelcomeManager["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(WelcomeManager.use(f).pipe(Effect.provide(layer)));

test("welcome stores a delivered message", async () => {
  await expect(run((m) => m.welcome("world"))).resolves.toEqual({
    id: "id-1",
    name: "world",
    message: "Hello, world!",
    status: "delivered",
  });
});

test("welcomeLater stores a pending message and queues its delivery", async () => {
  const [welcome, ids] = await run((m) =>
    Effect.gen(function* () {
      const welcome = yield* m.welcomeLater("world");
      // Give the worker a chance to take the job.
      while ((yield* Ref.get(queued)).length === 0) yield* Effect.sleep("1 millis");
      return [welcome, yield* Ref.get(queued)] as const;
    }),
  );
  expect(welcome.status).toBe("pending");
  expect(ids).toEqual([welcome.id]);
});

test("greet builds the greeting without storing a welcome", async () => {
  await expect(run((m) => Effect.all([m.greet("world"), m.recent()]))).resolves.toEqual([
    "Hello, world!",
    [],
  ]);
});

test("a storage failure is WelcomeUnavailable, with a safe message and the cause kept", async () => {
  const failing = WelcomeManagerLive.pipe(
    Layer.provide([
      FormattingStub,
      PunctuationStub,
      IdStub,
      ResourceAccess.succeed(MessageAccess, {
        migrate: () => Effect.void,
        store: () => Effect.void,
        markDelivered: () => Effect.void,
        listRecent: () =>
          Effect.fail(
            new MessageAccessError({ message: "Messages could not be read.", cause: "boom" }),
          ),
      }),
      Job.client(DeliveryJob),
    ]),
    Layer.provide(QueueUtilityMemory),
  );
  const error = await Effect.runPromise(
    WelcomeManager.use((m) => Effect.flip(m.recent())).pipe(Effect.provide(failing)),
  );
  expect(error.message).toBe("Welcomes are unavailable right now.");
  expect(error.cause).toMatchObject({ _tag: "MessageAccessError", cause: "boom" });
});

test("a blank name is an InvalidName", async () => {
  const error = await run((m) => Effect.flip(m.welcome(" ")));
  expect(error).toMatchObject({ _tag: "InvalidName", reason: "The name is blank." });
});
