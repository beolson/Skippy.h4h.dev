import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { PgClient } from "@effect/sql-pg";
import { DatabaseUtility, MessageAccessPostgres } from "@h4hkit/skippy-message-access-postgres";
import { Client, RuntimeLayer } from "@h4hkit/skippy-service-ifx";
import { StartupManagerLive } from "@h4hkit/skippy-startup-manager";
import { StartupManager } from "@h4hkit/skippy-startup-manager-contract";
import { Config, Effect, Layer } from "effect";
import { Command } from "effect/cli";

/** The Postgres connection, from `DB_URI` (Aspire injects it for the `db` database). */
const Postgres = PgClient.layerConfig({ url: Config.Redacted("DB_URI") });

/** `skippy startup`: runs the system startup tasks. A client of `StartupManager`. */
const startup = Command.make("startup", {}, () =>
  Client.call(StartupManager.use((manager) => manager.start())),
).pipe(
  Command.withDescription(
    "Run the system startup tasks, such as migrations. Run before starting the apps.",
  ),
  Command.provide(
    StartupManagerLive.pipe(
      Layer.provide(MessageAccessPostgres.pipe(Layer.provide(DatabaseUtility.layer))),
      Layer.provide(Postgres),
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
