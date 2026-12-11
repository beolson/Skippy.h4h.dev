/** Needs `DB_URI` (for example from a running `just dev`); skipped without it. */
import { PgClient } from "@effect/sql-pg";
import { describeMessageAccess } from "@h4hkit/skippy-message-access-contract/testing";
import { Config, Layer } from "effect";
import { DatabaseUtility } from "./database-utility";
import { MessageAccessPostgres } from "./message-access-postgres";

describeMessageAccess(
  "postgres",
  MessageAccessPostgres.pipe(
    Layer.provide(DatabaseUtility.layer),
    Layer.provide(PgClient.layerConfig({ url: Config.Redacted("DB_URI") })),
  ),
  {
    skip: process.env["DB_URI"] === undefined,
  },
);
