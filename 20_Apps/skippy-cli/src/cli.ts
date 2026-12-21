import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { CalendarAccessSchedulePostgres } from "@h4hkit/skippy-calendar-access-postgres";
import { KitchenAccessGroceriesPostgres } from "@h4hkit/skippy-kitchen-access-postgres";
import { TodoAccessTodosPostgres } from "@h4hkit/skippy-todo-access-postgres";
import { StorageUtilityS3 } from "@h4hkit/skippy-storage-utility-s3";
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import { QueueUtilityPostgres } from "@h4hkit/skippy-queue-utility-postgres";
import { Client, RuntimeLayer } from "@h4hkit/service-ifx";
import { StartupManagerLive } from "@h4hkit/skippy-startup-manager";
import { StartupManager } from "@h4hkit/skippy-startup-manager-contract";
import { UserAccessMembersPostgres } from "@h4hkit/skippy-user-access-postgres";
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

/** The calendar module's tables are migrated by its schedule service. */
const Calendar = CalendarAccessSchedulePostgres;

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
      Layer.provide([
        UserAccessMembersPostgres,
        Calendar,
        // The kitchen's tables by its groceries service, the todos' by its todos service.
        Layer.mergeAll(KitchenAccessGroceriesPostgres, TodoAccessTodosPostgres).pipe(
          Layer.provideMerge(StorageUtilityS3),
        ),
        QueueUtilityPostgres,
        WorkflowStorageMigrations,
      ]),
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
