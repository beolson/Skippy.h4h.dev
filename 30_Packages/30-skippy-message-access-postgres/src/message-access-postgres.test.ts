/** Needs `DB_URI` (for example from a running `just dev`); skipped without it. */
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import { describeMessageAccess } from "@h4hkit/skippy-message-access-contract/testing";
import { Layer } from "effect";
import { MessageAccessPostgres } from "./message-access-postgres";

describeMessageAccess(
  "postgres",
  MessageAccessPostgres.pipe(Layer.provide(DatabaseUtilityPostgres)),
  {
    skip: process.env["DB_URI"] === undefined,
  },
);
