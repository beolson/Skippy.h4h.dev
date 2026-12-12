import { Utility } from "@h4hkit/service-ifx";
import { type Effect, Schema } from "effect";

/** The queue could not accept or hand out an item, or its storage could not be migrated. */
export class QueueError extends Schema.TaggedError<QueueError>()("QueueError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

/**
 * Durable queues of JSON items, one per name. Jobs run on it: an app plugs it into the framework
 * with `Job.queueFrom(QueueUtility)`, so neither managers nor the framework know which queue
 * technology is behind it.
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
     * `maxAttempts` failed attempts (10 by default) the item is dead-lettered: marked failed and
     * never run again.
     *
     * Fails with the handler's error when the handler fails, and with a `QueueError` when the
     * queue itself fails.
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
>()("@h4hkit/skippy-queue-utility-contract/queue-utility") {}
