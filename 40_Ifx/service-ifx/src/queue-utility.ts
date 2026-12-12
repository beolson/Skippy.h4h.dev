import { Effect, Layer, Schema } from "effect";
import { PersistedQueue } from "effect/persistence";
import * as Utility from "./utility";

/** The queue could not accept or hand out an item, or its storage could not be migrated. */
export class QueueError extends Schema.TaggedError<QueueError>()("QueueError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

/** How many times an item is tried before it is dead-lettered, unless its job says otherwise. */
export const defaultMaxAttempts = 10;

/**
 * A durable queue of JSON items, named per job. Jobs (see `Job`) are built on it, so the framework
 * knows no queue technology: apps pick an implementation, such as `QueueUtilityPostgres`.
 */
export class QueueUtility extends Utility.Contract<
  QueueUtility,
  {
    /**
     * Brings the queue's storage up to date. Run once, at system startup (`StartupManager`), so
     * the apps themselves never change the schema.
     */
    migrate(): Effect.Effect<void, QueueError>;
    /** Adds an item and returns its id. Offering the same `id` twice adds it once. */
    offer(
      queue: string,
      item: unknown,
      options?: { readonly id?: string },
    ): Effect.Effect<string, QueueError>;
    /**
     * Waits for one item and runs `handler` on it. The item is acknowledged if the handler
     * succeeds, otherwise retried later with backoff. Delivery is at least once. After
     * `maxAttempts` failed attempts the item is dead-lettered: marked failed and never run again.
     *
     * The returned effect fails with the handler's error when the handler fails, and with a
     * `QueueError` when the queue itself fails.
     */
    take<E>(
      queue: string,
      handler: (
        item: unknown,
        meta: { readonly id: string; readonly attempts: number },
      ) => Effect.Effect<void, E>,
      options?: { readonly maxAttempts?: number },
    ): Effect.Effect<void, E | QueueError>;
  }
>()("@h4hkit/service-ifx/queue-utility") {}

const queueError = (message: string) => (cause: unknown) => new QueueError({ message, cause });

/**
 * Builds a `QueueUtility` on Effect's `PersistedQueue`. Implementations provide the store and how
 * to migrate it: `QueueUtilityMemory` below, or a technology-specific one in its own package.
 */
export const makeFromPersistedQueue = (options: {
  readonly migrate: Effect.Effect<void, QueueError>;
}) =>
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

    return QueueUtility.of({
      migrate: () => options.migrate,
      offer: (name, item, offerOptions) =>
        queue(name).pipe(
          Effect.flatMap((q) =>
            q.offer(item, offerOptions?.id === undefined ? undefined : { id: offerOptions.id }),
          ),
          Effect.mapError(queueError(`Could not queue an item on "${name}".`)),
        ),
      take: (name, handler, takeOptions) =>
        queue(name, takeOptions?.maxAttempts).pipe(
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
  });

/** `QueueUtility` in memory. For tests only: items are lost when the process stops. */
export const QueueUtilityMemory = Utility.layer(
  QueueUtility,
  makeFromPersistedQueue({ migrate: Effect.void }),
).pipe(Layer.provide(PersistedQueue.layer), Layer.provide(PersistedQueue.layerStoreMemory));
