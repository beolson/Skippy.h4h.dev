import { makeFromPersistedQueue, QueueError, QueueUtility, Utility } from "@h4hkit/service-ifx";
import { Effect, Layer } from "effect";
import { PersistedQueue } from "effect/persistence";
import { SqlClient } from "effect/sql";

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
    const migrate = Effect.scoped(Layer.build(PersistedQueue.layerMigrationsSql())).pipe(
      Effect.provideService(SqlClient.SqlClient, sql),
      Effect.asVoid,
      Effect.catchDefect((cause) =>
        Effect.fail(new QueueError({ message: "The job queues could not be migrated.", cause })),
      ),
    );
    return yield* makeFromPersistedQueue({ migrate });
  }),
).pipe(Layer.provide(PersistedQueue.layer), Layer.provide(PersistedQueue.layerStorageSql()));
