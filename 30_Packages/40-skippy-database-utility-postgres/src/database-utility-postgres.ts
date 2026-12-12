import { PgClient } from "@effect/sql-pg";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { Utility } from "@h4hkit/service-ifx";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import { Config, Effect, Layer } from "effect";

/** The connection pool, from the `DB_URI` that Aspire injects for the `db` database. */
const Connection = PgClient.layerConfig({ url: Config.Redacted("DB_URI") });

/**
 * `DatabaseUtility` on Postgres. It opens the app's one connection pool and provides it as well
 * (`PgClient`, `SqlClient`), so the other Postgres-backed infrastructure in an app, such as
 * `QueueUtilityPostgres` and the workflow engine, shares it.
 */
export const DatabaseUtilityPostgres = Utility.layer(
  DatabaseUtility,
  Effect.map(PgDrizzle.makeWithDefaults(), (drizzle) => ({ drizzle })),
).pipe(Layer.provideMerge(Connection));
