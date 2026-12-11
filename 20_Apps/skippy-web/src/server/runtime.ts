import "@tanstack/react-start/server-only";
import { PgClient } from "@effect/sql-pg";
import { DeliveryJob } from "@h4hkit/skippy-delivery-manager-contract";
import { FormattingEngineLive } from "@h4hkit/skippy-formatting-engine";
import { IdUtilityNanoid } from "@h4hkit/skippy-id-utility";
import { DatabaseUtility, MessageAccessPostgres } from "@h4hkit/skippy-message-access-postgres";
import { PunctuationEngineLive } from "@h4hkit/skippy-punctuation-engine";
import { QueueUtilityPostgres } from "@h4hkit/skippy-queue-utility-postgres";
import { Client, Job, RuntimeLayer } from "@h4hkit/skippy-service-ifx";
import { WelcomeManagerLive } from "@h4hkit/skippy-welcome-manager";
import { Config, Layer } from "effect";

/** The Postgres connection, from the `DB_URI` Aspire injects for the `db` database. */
const Postgres = PgClient.layerConfig({ url: Config.Redacted("DB_URI") });

/** The implementations this app chooses for each contract the managers need. */
const Implementations = Layer.mergeAll(
  FormattingEngineLive.pipe(Layer.provide(PunctuationEngineLive)),
  IdUtilityNanoid,
  MessageAccessPostgres.pipe(Layer.provide(DatabaseUtility.layer)),
  Job.client(DeliveryJob).pipe(Layer.provide(QueueUtilityPostgres)),
);

/**
 * The app's single runtime. Server functions are clients: through it they can call only managers.
 * `DeliveryManager` is not here; it runs in the worker, reached through `DeliveryJob`.
 */
export const client = Client.runtime(
  WelcomeManagerLive.pipe(
    Layer.provide(Implementations),
    Layer.provide(Postgres),
    Layer.provideMerge(RuntimeLayer),
  ),
);
