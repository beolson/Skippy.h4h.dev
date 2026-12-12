import { NodeRuntime } from "@effect/platform-node";
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import { QueueUtility } from "@h4hkit/skippy-queue-utility-contract";
import { QueueUtilityPostgres } from "@h4hkit/skippy-queue-utility-postgres";
import { Job, RuntimeLayer } from "@h4hkit/service-ifx";
import { Layer } from "effect";
import {
  ClusterWorkflowEngine,
  RunnerHealth,
  Runners,
  Sharding,
  ShardingConfig,
  SqlMessageStorage,
  SqlRunnerStorage,
} from "effect/cluster";
import { Digest } from "effect/crypto";
import { Managers, Workers } from "./worker";

/**
 * This process as the cluster's single runner, as `SingleRunner.layer` builds it, but with
 * storage that doesn't migrate: `skippy startup` creates the tables, so the worker needs no DDL.
 */
const SingleRunner = Sharding.layer.pipe(
  Layer.provideMerge(Runners.layerNoop),
  Layer.provideMerge(SqlMessageStorage.layerStorage({})),
  Layer.provide([SqlRunnerStorage.layerStorage({}), RunnerHealth.layerNoop]),
  Layer.provide(ShardingConfig.layerFromEnv()),
);

/** Durable workflows on Postgres, in a single runner (this process). */
const WorkflowEngineLayer = ClusterWorkflowEngine.layer.pipe(
  Layer.provideMerge(SingleRunner),
  Layer.provide(Digest.layerWebCrypto),
);

const Main = Workers.pipe(
  Layer.provide(Managers),
  Layer.provide(WorkflowEngineLayer),
  Layer.provide(Job.queueFrom(QueueUtility)),
  Layer.provide(QueueUtilityPostgres),
  Layer.provide(DatabaseUtilityPostgres),
  Layer.provide(RuntimeLayer),
);

NodeRuntime.runMain(Layer.launch(Main));
