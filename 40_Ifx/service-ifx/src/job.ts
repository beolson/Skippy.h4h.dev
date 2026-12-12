import { Cause, Context, Effect, Layer, Metric, Schedule, Schema, type Scope } from "effect";
import type { Branded, CheckDependencies } from "./kind";
import { defaultMaxAttempts, JobQueue, type JobQueueError } from "./job-queue";

export { queueFrom, queueMemory } from "./job-queue";

/**
 * The service a manager depends on to queue a job. It is the only way one manager may cause
 * another manager to run: the target manager runs later, in whichever app hosts the job's worker.
 */
export interface JobClient<Name extends string> extends Branded<"job-client"> {
  readonly key: `@h4hkit/service-ifx/job/${Name}`;
}

export interface JobClientShape<Payload> {
  /** Queues the job and returns its id. Offering the same `id` twice queues it once. */
  enqueue(
    payload: Payload,
    options?: { readonly id?: string },
  ): Effect.Effect<string, JobQueueError | Schema.SchemaError>;
}

/** A job: a named, schema-encoded call from one manager to another, carried by the `JobQueue`. */
export interface Job<Name extends string, Fields extends Schema.Struct.Fields> {
  readonly name: Name;
  readonly payload: Schema.Struct<Fields>;
  /** How many times a run is tried before the job is dead-lettered. */
  readonly maxAttempts: number;
  /** The job-client contract a calling manager depends on. */
  readonly Client: Context.Service<
    JobClient<Name>,
    JobClientShape<Schema.Struct<Fields>["Type"]>
  > & {
    readonly kind: "job-client";
  };
}

/**
 * Declares a job. Put it in the target manager's contract package, so the calling manager and
 * the worker both depend on the contract, never on each other.
 *
 * A failed run is retried with backoff. After `maxAttempts` failed runs (default 10) the job is
 * dead-lettered: it is logged as an error, counted in the `job_dead_lettered` metric and never
 * run again.
 */
export const make = <const Name extends string, Fields extends Schema.Struct.Fields>(
  name: Name,
  options: { readonly payload: Fields; readonly maxAttempts?: number },
): Job<Name, Fields> => ({
  name,
  payload: Schema.Struct(options.payload),
  maxAttempts: options.maxAttempts ?? defaultMaxAttempts,
  Client: Object.assign(
    Context.Service<JobClient<Name>, JobClientShape<Schema.Struct<Fields>["Type"]>>(
      `@h4hkit/service-ifx/job/${name}`,
    ),
    { kind: "job-client" as const },
  ),
});

type Codec<Fields extends Schema.Struct.Fields> = Schema.Codec<
  Schema.Struct<Fields>["Type"],
  unknown
>;

/** Provides the job's client, which a calling manager uses to queue it. */
export const client = <Name extends string, Fields extends Schema.Struct.Fields>(
  job: Job<Name, Fields>,
): Layer.Layer<JobClient<Name>, never, JobQueue> =>
  Layer.effect(
    job.Client,
    JobQueue.useSync((queue) => {
      const encode = Schema.encodeUnknownEffect(job.payload as unknown as Codec<Fields>);
      return job.Client.of({
        enqueue: (payload, options) =>
          encode(payload).pipe(
            Effect.flatMap((item) => queue.offer(job.name, item, options)),
            Effect.withSpan(`Job.enqueue ${job.name}`),
          ),
      });
    }),
  );

/** Jobs that failed their last attempt and will never run again. */
const deadLettered = Metric.counter("job_dead_lettered", {
  description: "Jobs that failed their last attempt and will never run again",
  incremental: true,
});

/**
 * How long a worker waits after the queue itself fails (not a job), before taking again: from
 * 200 milliseconds, doubling, up to 30 seconds. It starts over once a take succeeds.
 */
const queueBackoff = Schedule.min([
  Schedule.exponential("200 millis"),
  Schedule.spaced("30 seconds"),
]);

/** Marks a failed run, already logged, so the worker can tell it from a failure of the queue. */
const runFailed: unique symbol = Symbol("runFailed");

/**
 * Runs a job's worker for as long as the layer lives. The handler is a client of the target
 * manager: it may call only managers.
 *
 * A failed run is logged and retried by the queue with backoff, until the job's `maxAttempts`;
 * then it is dead-lettered. When the queue itself fails, such as when its database is
 * unreachable, the worker backs off (see `queueBackoff`) rather than retrying at once.
 */
export const worker = <Name extends string, Fields extends Schema.Struct.Fields, E, R>(
  job: Job<Name, Fields>,
  handler: (
    payload: Schema.Struct<Fields>["Type"],
  ) => Effect.Effect<void, E, R> & CheckDependencies<"client", R>,
): Layer.Layer<never, never, JobQueue | Exclude<R, Scope.Scope>> =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const queue = yield* JobQueue;
      const context = yield* Effect.context<R>();
      const decode = Schema.decodeUnknownEffect(job.payload as unknown as Codec<Fields>);

      const reportFailure = (cause: Cause.Cause<unknown>, id: string, attempts: number) =>
        attempts >= job.maxAttempts
          ? Effect.logError(
              `Job ${job.name} failed its last attempt (${attempts} of ${job.maxAttempts}) and was dead-lettered`,
              Cause.pretty(cause),
            ).pipe(
              Effect.andThen(Metric.update(deadLettered, 1)),
              Effect.annotateLogs({ "job.name": job.name, "job.id": id }),
            )
          : Effect.logWarning(
              `Job ${job.name} failed (attempt ${attempts} of ${job.maxAttempts}); the queue will retry it`,
              Cause.pretty(cause),
            ).pipe(Effect.annotateLogs({ "job.name": job.name, "job.id": id }));

      const run = (item: unknown, { id, attempts }: { id: string; attempts: number }) =>
        decode(item).pipe(
          Effect.flatMap((payload) => handler(payload) as Effect.Effect<void, E, R>),
          Effect.provide(context),
          Effect.withSpan(`Job.run ${job.name}`, { attributes: { "job.id": id, attempts } }),
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.failCause(cause as Cause.Cause<never>)
              : Effect.andThen(reportFailure(cause, id, attempts), Effect.fail(runFailed)),
          ),
        );

      const takeOne = queue.take(job.name, run, { maxAttempts: job.maxAttempts }).pipe(
        Effect.catchIf(
          (error) => error === runFailed,
          () => Effect.void,
        ),
      );

      const takeWithBackoff = takeOne.pipe(
        Effect.tapCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : Effect.logWarning(
                `The queue for job ${job.name} failed; taking again after a pause`,
                Cause.pretty(cause),
              ),
        ),
        Effect.retry(queueBackoff),
      );

      yield* Effect.forkScoped(Effect.forever(takeWithBackoff));
    }),
  ) as Layer.Layer<never, never, JobQueue | Exclude<R, Scope.Scope>>;
