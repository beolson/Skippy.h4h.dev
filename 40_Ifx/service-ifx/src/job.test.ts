import { Effect, Layer, Ref, Schema } from "effect";
import { expect, test } from "vite-plus/test";
import { Job, QueueUtilityMemory } from "./index";

const PingJob = Job.make("ping", { payload: { n: Schema.Number } });

test("a queued job runs once in its worker", async () => {
  const seen = Ref.makeUnsafe<ReadonlyArray<number>>([]);
  const Worker = Job.worker(PingJob, ({ n }) => Ref.update(seen, (all) => [...all, n]));

  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* PingJob.Client;
      yield* client.enqueue({ n: 1 }, { id: "one" });
      yield* client.enqueue({ n: 1 }, { id: "one" }); // same id: queued once
      yield* client.enqueue({ n: 2 });
      while ((yield* Ref.get(seen)).length < 2) yield* Effect.sleep("1 millis");
      return yield* Ref.get(seen);
    }).pipe(
      Effect.provide(
        Layer.merge(Job.client(PingJob), Worker).pipe(Layer.provide(QueueUtilityMemory)),
      ),
    ),
  );
  expect(result).toEqual([1, 2]);
});
