import { Effect, Layer, Schema } from "effect";
import { PersistedQueue } from "effect/persistence";
import * as Utility from "./utility";

/** The queue could not accept or hand out an item. */
export class QueueError extends Schema.TaggedError<QueueError>()("QueueError", {
  message: Schema.String,
}) {}

/**
 * A durable queue of JSON items, named per job. Jobs (see `Job`) are built on it, so the framework
 * knows no queue technology: apps pick an implementation, such as `QueueUtilityPostgres`.
 */
export class QueueUtility extends Utility.Contract<
  QueueUtility,
  {
    /** Adds an item and returns its id. Offering the same `id` twice adds it once. */
    offer(
      queue: string,
      item: unknown,
      options?: { readonly id?: string },
    ): Effect.Effect<string, QueueError>;
    /**
     * Waits for one item and runs `handler` on it. The item is acknowledged if the handler
     * succeeds, otherwise retried later. Delivery is at least once.
     */
    take(
      queue: string,
      handler: (
        item: unknown,
        meta: { readonly id: string; readonly attempts: number },
      ) => Effect.Effect<void, unknown>,
    ): Effect.Effect<void, unknown>;
  }
>()("@h4hkit/skippy-service-ifx/queue-utility") {}

const queueError = (cause: { readonly message: string }) =>
  new QueueError({ message: cause.message });

/**
 * Builds a `QueueUtility` on Effect's `PersistedQueue`. Implementations provide the store:
 * `QueueUtilityMemory` below, or a technology-specific one in its own package.
 */
export const makeFromPersistedQueue = Effect.gen(function* () {
  const factory = yield* PersistedQueue.PersistedQueueFactory;
  const queues = new Map<string, PersistedQueue.PersistedQueue<unknown>>();
  const queue = (name: string) =>
    Effect.suspend(() => {
      const existing = queues.get(name);
      if (existing) return Effect.succeed(existing);
      return Effect.tap(factory.make({ name, schema: Schema.Unknown }), (q) =>
        Effect.sync(() => queues.set(name, q)),
      );
    });

  return QueueUtility.of({
    offer: (name, item, options) =>
      queue(name).pipe(
        Effect.flatMap((q) =>
          q.offer(item, options?.id === undefined ? undefined : { id: options.id }),
        ),
        Effect.mapError(queueError),
      ),
    take: (name, handler) => queue(name).pipe(Effect.flatMap((q) => q.take(handler))),
  });
});

/** `QueueUtility` in memory. For tests only: items are lost when the process stops. */
export const QueueUtilityMemory = Utility.layer(QueueUtility, makeFromPersistedQueue).pipe(
  Layer.provide(PersistedQueue.layer),
  Layer.provide(PersistedQueue.layerStoreMemory),
);
