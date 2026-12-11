import { NodeRuntime } from "@effect/platform-node";
import { PgClient } from "@effect/sql-pg";
import { QueueUtilityPostgres } from "@h4hkit/skippy-queue-utility-postgres";
import { RuntimeLayer } from "@h4hkit/skippy-service-ifx";
import { Config, Layer } from "effect";
import { ClusterWorkflowEngine, SingleRunner } from "effect/cluster";
import { Digest } from "effect/crypto";
import { Managers, Workers } from "./worker";

/** The Postgres connection, from the `DB_URI` Aspire injects for the `db` database. */
const Postgres = PgClient.layerConfig({ url: Config.Redacted("DB_URI") });

/** Durable workflows on Postgres, in a single runner (this process). */
const WorkflowEngineLayer = ClusterWorkflowEngine.layer.pipe(
  Layer.provideMerge(SingleRunner.layer()),
  Layer.provide(Digest.layerWebCrypto),
);

const Main = Workers.pipe(
  Layer.provide(Managers),
  Layer.provide(WorkflowEngineLayer),
  Layer.provide(QueueUtilityPostgres),
  Layer.provide(Postgres),
  Layer.provide(RuntimeLayer),
);

NodeRuntime.runMain(Layer.launch(Main));
