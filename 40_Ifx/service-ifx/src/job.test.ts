import { Effect, Layer, Logger, Ref, Schema } from "effect";
import { TestClock } from "effect/testing";
import { expect, test } from "vite-plus/test";
import { Job, JobQueue, JobQueueError, Utility } from "./index";

const PingJob = Job.make("ping", { payload: { n: Schema.Number } });

/** Collects what is logged, as `level: first message part`. */
const captureLogs = () => {
  const lines: Array<string> = [];
  const logger = Logger.make(({ logLevel, message }) => {
    lines.push(`${logLevel}: ${String(Array.isArray(message) ? message[0] : message)}`);
  });
  return { lines, layer: Logger.layer([logger]) };
};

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
      Effect.timeout("5 seconds"),
      Effect.provide(Layer.merge(Job.client(PingJob), Worker).pipe(Layer.provide(Job.queueMemory))),
    ),
  );
  expect(result).toEqual([1, 2]);
});

test("a job that fails its last attempt is dead-lettered: logged as an error, never run again", async () => {
  const OnceJob = Job.make("once", { payload: { n: Schema.Number }, maxAttempts: 1 });
  const runs = Ref.makeUnsafe(0);
  const Worker = Job.worker(OnceJob, () =>
    Effect.andThen(
      Ref.update(runs, (n) => n + 1),
      Effect.fail("broken"),
    ),
  );
  const logs = captureLogs();

  const count = await Effect.runPromise(
    Effect.gen(function* () {
      yield* (yield* OnceJob.Client).enqueue({ n: 1 });
      while (!logs.lines.some((line) => line.startsWith("Error:"))) {
        yield* Effect.sleep("1 millis");
      }
      yield* Effect.sleep("50 millis"); // time for a retry, if there were one
      return yield* Ref.get(runs);
    }).pipe(
      Effect.timeout("5 seconds"),
      Effect.provide(Layer.merge(Job.client(OnceJob), Worker).pipe(Layer.provide(Job.queueMemory))),
      Effect.provide(logs.layer),
    ),
  );
  expect(count).toBe(1);
  expect(logs.lines).toContainEqual(
    "Error: Job once failed its last attempt (1 of 1) and was dead-lettered",
  );
});

test("when the queue itself fails, the worker backs off instead of spinning", async () => {
  const takes = Ref.makeUnsafe(0);
  const BrokenQueue = Layer.succeed(JobQueue, {
    offer: () => Effect.succeed(""),
    take: () =>
      Effect.andThen(
        Ref.update(takes, (n) => n + 1),
        Effect.fail(new JobQueueError({ message: "the database is down" })),
      ),
  });
  const Worker = Job.worker(PingJob, () => Effect.void);
  const logs = captureLogs();

  const count = await Effect.runPromise(
    Effect.gen(function* () {
      // Backoff from 200 ms, doubling: takes at 0, 200 ms and 600 ms within the first second.
      for (let ms = 0; ms < 1000; ms += 50) yield* TestClock.adjust("50 millis");
      return yield* Ref.get(takes);
    }).pipe(
      Effect.provide(Worker.pipe(Layer.provide(BrokenQueue))),
      Effect.provide(TestClock.layer()),
      Effect.provide(logs.layer),
    ),
  );
  expect(count).toBe(3);
  expect(logs.lines.filter((line) => line.startsWith("Warn:"))).toHaveLength(3);
});

test("queueFrom runs jobs on a queue utility, and tells the queue's failures from the job's", async () => {
  class QueueFailed extends Schema.TaggedError<QueueFailed>()("QueueFailed", {}) {}
  class Queue extends Utility.Contract<
    Queue,
    {
      offer(queue: string, item: unknown): Effect.Effect<string, QueueFailed>;
      take<E>(
        queue: string,
        handler: (item: unknown, meta: { id: string; attempts: number }) => Effect.Effect<void, E>,
      ): Effect.Effect<void, E | QueueFailed>;
    }
  >()("test/queue-utility") {}
  const items: Array<unknown> = [];
  const FakeQueue = Utility.succeed(Queue, {
    offer: (_, item) =>
      item === "refuse"
        ? Effect.fail(new QueueFailed())
        : Effect.sync(() => items.push(item)).pipe(Effect.as("id")),
    take: (_, handler) =>
      items.length === 0
        ? Effect.fail(new QueueFailed())
        : handler(items.shift(), { id: "id", attempts: 1 }),
  });

  const [offered, refused, handlerError, queueError] = await Effect.runPromise(
    Effect.gen(function* () {
      const queue = yield* JobQueue;
      const offered = yield* queue.offer("q", 1);
      const refused = yield* Effect.flip(queue.offer("q", "refuse"));
      const handlerError = yield* Effect.flip(queue.take("q", () => Effect.fail("job failed")));
      const queueError = yield* Effect.flip(queue.take("q", () => Effect.void));
      return [offered, refused, handlerError, queueError] as const;
    }).pipe(Effect.provide(Job.queueFrom(Queue).pipe(Layer.provide(FakeQueue)))),
  );
  expect(offered).toBe("id");
  expect(refused).toMatchObject({ _tag: "JobQueueError", cause: { _tag: "QueueFailed" } });
  expect(handlerError).toBe("job failed");
  expect(queueError).toMatchObject({ _tag: "JobQueueError", cause: { _tag: "QueueFailed" } });
});
