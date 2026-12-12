import { QueueError, QueueUtility } from "@h4hkit/skippy-queue-utility-contract";
import { Utility } from "@h4hkit/service-ifx";
import { Effect, Layer, Schema } from "effect";
import { PersistedQueue } from "effect/persistence";
import { SqlClient } from "effect/sql";

/** How many times an item is tried before it is dead-lettered, unless the caller says otherwise. */
const defaultMaxAttempts = 10;

const queueError = (message: string) => (cause: unknown) => new QueueError({ message, cause });

/**
 * `QueueUtility` stored in Postgres, through Effect's SQL-backed `PersistedQueue`. Requires
 * `SqlClient`, which `DatabaseUtilityPostgres` provides with the app's connection. Every app
 * connected to the same database shares the queues.
 *
 * Its table is created by `migrate()`, which `StartupManager` runs at system startup; the apps
 * only read and write it.
 */
export const QueueUtilityPostgres = Utility.layer(
  QueueUtility,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const factory = yield* PersistedQueue.PersistedQueueFactory;

    // One PersistedQueue per name and attempt limit, made on first use.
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

    return {
      migrate: () =>
        Effect.scoped(Layer.build(PersistedQueue.layerMigrationsSql())).pipe(
          Effect.provideService(SqlClient.SqlClient, sql),
          Effect.asVoid,
          Effect.catchDefect((cause) =>
            Effect.fail(queueError("The job queues could not be migrated.")(cause)),
          ),
        ),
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
    } satisfies QueueUtility["Service"];
  }),
).pipe(Layer.provide(PersistedQueue.layer), Layer.provide(PersistedQueue.layerStorageSql()));
