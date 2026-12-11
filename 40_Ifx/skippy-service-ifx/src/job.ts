import { Cause, Context, Effect, Layer, Schema, type Scope } from "effect";
import type { Branded, CheckDependencies } from "./kind";
import { type QueueError, QueueUtility } from "./queue-utility";

/**
 * The service a manager depends on to queue a job. It is the only way one manager may cause
 * another manager to run: the target manager runs later, in whichever app hosts the job's worker.
 */
export interface JobClient<Name extends string> extends Branded<"job-client"> {
  readonly key: `@h4hkit/skippy-service-ifx/job/${Name}`;
}

export interface JobClientShape<Payload> {
  /** Queues the job and returns its id. Offering the same `id` twice queues it once. */
  enqueue(
    payload: Payload,
    options?: { readonly id?: string },
  ): Effect.Effect<string, QueueError | Schema.SchemaError>;
}

/** A job: a named, schema-encoded call from one manager to another, carried by `QueueUtility`. */
export interface Job<Name extends string, Fields extends Schema.Struct.Fields> {
  readonly name: Name;
  readonly payload: Schema.Struct<Fields>;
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
 */
export const make = <const Name extends string, Fields extends Schema.Struct.Fields>(
  name: Name,
  options: { readonly payload: Fields },
): Job<Name, Fields> => ({
  name,
  payload: Schema.Struct(options.payload),
  Client: Object.assign(
    Context.Service<JobClient<Name>, JobClientShape<Schema.Struct<Fields>["Type"]>>(
      `@h4hkit/skippy-service-ifx/job/${name}`,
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
): Layer.Layer<JobClient<Name>, never, QueueUtility> =>
  Layer.effect(
    job.Client,
    QueueUtility.useSync((queue) => {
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

/**
 * Runs a job's worker for as long as the layer lives. The handler is a client of the target
 * manager: it may call only managers. A failed run is retried by the queue.
 */
export const worker = <Name extends string, Fields extends Schema.Struct.Fields, E, R>(
  job: Job<Name, Fields>,
  handler: (
    payload: Schema.Struct<Fields>["Type"],
  ) => Effect.Effect<void, E, R> & CheckDependencies<"client", R>,
): Layer.Layer<never, never, QueueUtility | Exclude<R, Scope.Scope>> =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const queue = yield* QueueUtility;
      const context = yield* Effect.context<R>();
      const decode = Schema.decodeUnknownEffect(job.payload as unknown as Codec<Fields>);
      const runOne = queue
        .take(job.name, (item, { id, attempts }) =>
          decode(item).pipe(
            Effect.flatMap((payload) => handler(payload) as Effect.Effect<void, E, R>),
            Effect.provide(context),
            Effect.withSpan(`Job.run ${job.name}`, { attributes: { "job.id": id, attempts } }),
          ),
        )
        .pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning(
              `Job ${job.name} failed; the queue will retry it`,
              Cause.pretty(cause),
            ),
          ),
        );
      yield* Effect.forkScoped(Effect.forever(runOne));
    }),
  ) as Layer.Layer<never, never, QueueUtility | Exclude<R, Scope.Scope>>;
