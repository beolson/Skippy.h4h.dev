import { Context, Effect, Layer, Schema } from "effect";
import { PersistedQueue } from "effect/persistence";

/** The job queue could not accept or hand out an item. `cause` is the queue's own error. */
export class JobQueueError extends Schema.TaggedError<JobQueueError>()("JobQueueError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

/** How many times an item is tried before it is dead-lettered, unless its job says otherwise. */
export const defaultMaxAttempts = 10;

/**
 * What jobs need from a queue. `Job` is built on this port rather than on a service, so the
 * framework knows no queue technology and depends on nothing in `30_Packages`. An app plugs a
 * queue utility into it with `queueFrom`; tests use `queueMemory`.
 */
export interface JobQueueShape {
  /** Adds an item to the named queue and returns its id. Offering the same `id` twice adds it once. */
  offer(
    queue: string,
    item: unknown,
    options?: { readonly id?: string },
  ): Effect.Effect<string, JobQueueError>;
  /**
   * Waits for one item and runs `handler` on it. The item is acknowledged if the handler
   * succeeds, otherwise retried later with backoff. Delivery is at least once. After
   * `maxAttempts` failed attempts the item is dead-lettered: marked failed and never run again.
   *
   * Fails with the handler's error when the handler fails, and with `JobQueueError` when the
   * queue itself fails.
   */
  take<E>(
    queue: string,
    handler: (
      item: unknown,
      meta: { readonly id: string; readonly attempts: number },
    ) => Effect.Effect<void, E>,
    options?: { readonly maxAttempts?: number },
  ): Effect.Effect<void, E | JobQueueError>;
}

/** The queue jobs run on. App wiring, not a service: provide it with `queueFrom` or `queueMemory`. */
export class JobQueue extends Context.Service<JobQueue, JobQueueShape>()(
  "@h4hkit/service-ifx/job-queue",
) {}

/** Any queue with the shape jobs need, whatever its errors: a queue utility's contract. */
export interface QueueLike {
  offer(
    queue: string,
    item: unknown,
    options?: { readonly id?: string },
  ): Effect.Effect<string, unknown>;
  take<E>(
    queue: string,
    handler: (
      item: unknown,
      meta: { readonly id: string; readonly attempts: number },
    ) => Effect.Effect<void, E>,
    options?: { readonly maxAttempts?: number },
  ): Effect.Effect<void, unknown>;
}

/** Wraps a handler's error, so `queueFrom` can tell it from an error of the queue itself. */
class HandlerFailed<E> {
  constructor(readonly error: E) {}
}

/**
 * Runs jobs on a queue utility: `Job.queueFrom(QueueUtility)`. The queue's own errors become
 * `JobQueueError`s, with the original as `cause`.
 */
export const queueFrom = <I, S extends QueueLike>(
  queue: Context.Key<I, S>,
): Layer.Layer<JobQueue, never, I> =>
  Layer.effect(
    JobQueue,
    Effect.map(queue, (q) =>
      JobQueue.of({
        offer: (name, item, options) =>
          q
            .offer(name, item, options)
            .pipe(
              Effect.mapError(
                (cause) =>
                  new JobQueueError({ message: `Could not queue an item on "${name}".`, cause }),
              ),
            ),
        take: <E>(
          name: string,
          handler: (
            item: unknown,
            meta: { readonly id: string; readonly attempts: number },
          ) => Effect.Effect<void, E>,
          options?: { readonly maxAttempts?: number },
        ) =>
          q
            .take(
              name,
              (item, meta) =>
                handler(item, meta).pipe(Effect.mapError((error) => new HandlerFailed(error))),
              options,
            )
            .pipe(
              Effect.mapError((error): E | JobQueueError =>
                error instanceof HandlerFailed
                  ? (error.error as E)
                  : new JobQueueError({
                      message: `Could not take an item from "${name}".`,
                      cause: error,
                    }),
              ),
            ),
      }),
    ),
  );

/** A job queue in memory. For tests only: items are lost when the process stops. */
export const queueMemory: Layer.Layer<JobQueue> = Layer.effect(
  JobQueue,
  Effect.gen(function* () {
    const factory = yield* PersistedQueue.PersistedQueueFactory;
    const queues = new Map<string, PersistedQueue.PersistedQueue<unknown>>();
    const queue = (name: string, maxAttempts = defaultMaxAttempts) =>
      Effect.suspend(() => {
        const key = `${name}\u0000${maxAttempts}`;
        const existing = queues.get(key);
        if (existing) return Effect.succeed(existing);
        return Effect.tap(factory.make({ name, schema: Schema.Unknown, maxAttempts }), (q) =>
          Effect.sync(() => queues.set(key, q)),
        );
      });
    const queueError = (message: string) => (cause: unknown) =>
      new JobQueueError({ message, cause });

    return JobQueue.of({
      offer: (name, item, options) =>
        queue(name).pipe(
          Effect.flatMap((q) =>
            q.offer(item, options?.id === undefined ? undefined : { id: options.id }),
          ),
          Effect.mapError(queueError(`Could not queue an item on "${name}".`)),
        ),
      take: (name, handler, options) =>
        queue(name, options?.maxAttempts).pipe(
          Effect.flatMap((q) =>
            q.take(handler).pipe(
              Effect.catchIf(
                (error): error is PersistedQueue.PersistedQueueError =>
                  error instanceof PersistedQueue.PersistedQueueError,
                (error) => Effect.fail(queueError(`Could not take an item from "${name}".`)(error)),
              ),
            ),
          ),
        ),
    });
  }),
).pipe(Layer.provide(PersistedQueue.layer), Layer.provide(PersistedQueue.layerStoreMemory));
