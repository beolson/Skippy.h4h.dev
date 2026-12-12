/** Needs `DB_URI` (for example from a running `just dev`); skipped without it. */
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { sql } from "drizzle-orm";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";
import { DatabaseUtilityPostgres } from "./database-utility-postgres";

test.skipIf(process.env["DB_URI"] === undefined)("queries the database", async () => {
  const rows = await Effect.runPromise(
    DatabaseUtility.use(({ drizzle }) => drizzle.execute(sql`select 1 as one`)).pipe(
      Effect.provide(DatabaseUtilityPostgres),
    ),
  );
  expect(rows).toMatchObject({ rows: [{ one: 1 }] });
});
