import { makeFromPersistedQueue, QueueUtility, Utility } from "@h4hkit/skippy-service-ifx";
import { Layer } from "effect";
import { PersistedQueue } from "effect/persistence";

/**
 * `QueueUtility` stored in Postgres, through Effect's SQL-backed `PersistedQueue`. It creates its
 * table on first use. Requires `SqlClient`, which the app provides with its Postgres connection.
 * Every app connected to the same database shares the queues.
 */
export const QueueUtilityPostgres = Utility.layer(QueueUtility, makeFromPersistedQueue).pipe(
  Layer.provide(PersistedQueue.layer),
  Layer.provide(PersistedQueue.layerStoreSql()),
);
