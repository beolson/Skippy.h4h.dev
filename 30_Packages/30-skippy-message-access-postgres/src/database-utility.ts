import { Utility } from "@h4hkit/skippy-service-ifx";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import { Effect } from "effect";

/**
 * The Drizzle database over Postgres, as a utility: `MessageAccessPostgres` depends on this rather
 * than on the driver. Requires `PgClient`, which the app provides with its connection.
 */
export class DatabaseUtility extends Utility.Contract<
  DatabaseUtility,
  { readonly drizzle: PgDrizzle.EffectPgDatabase }
>()("@h4hkit/skippy-message-access-postgres/database-utility") {
  static readonly layer = Utility.layer(
    DatabaseUtility,
    Effect.map(PgDrizzle.makeWithDefaults(), (drizzle) => ({ drizzle })),
  );
}
