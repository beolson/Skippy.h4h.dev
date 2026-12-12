import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import { MessageAccessPostgres } from "@h4hkit/skippy-message-access-postgres";
import { QueueUtilityPostgres } from "@h4hkit/skippy-queue-utility-postgres";
import { Client, RuntimeLayer } from "@h4hkit/service-ifx";
import { StartupManagerLive } from "@h4hkit/skippy-startup-manager";
import { StartupManager } from "@h4hkit/skippy-startup-manager-contract";
import { Effect, Layer } from "effect";
import { Command } from "effect/cli";
import { SqlMessageStorage, SqlRunnerStorage } from "effect/cluster";

/**
 * The workflow engine's tables. The engine is app wiring rather than a service, so its migrations
 * are wiring too: they run here, while the startup layer is built, and the worker only reads and
 * writes the tables.
 */
const WorkflowStorageMigrations = Layer.mergeAll(
  SqlMessageStorage.layerMigrations({}),
  SqlRunnerStorage.layerMigrations({}),
);

/**
 * `skippy startup`: runs the system startup tasks. A client of `StartupManager`. All schema
 * changes happen here, so the apps never change the schema.
 */
const startup = Command.make("startup", {}, () =>
  Client.call(StartupManager.use((manager) => manager.start())),
).pipe(
  Command.withDescription(
    "Run the system startup tasks, such as migrations. Run before starting the apps.",
  ),
  Command.provide(
    StartupManagerLive.pipe(
      Layer.provide([MessageAccessPostgres, QueueUtilityPostgres, WorkflowStorageMigrations]),
      Layer.provide(DatabaseUtilityPostgres),
    ),
  ),
);

const skippy = Command.make("skippy").pipe(
  Command.withDescription("Skippy operations tasks."),
  Command.withSubcommands([startup]),
);

NodeRuntime.runMain(
  Command.run(skippy, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    Effect.provide(RuntimeLayer),
  ),
);
