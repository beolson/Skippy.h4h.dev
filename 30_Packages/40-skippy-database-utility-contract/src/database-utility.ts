import { Utility } from "@h4hkit/service-ifx";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";

/**
 * The system's Postgres database, through Drizzle's native Effect driver. Every ResourceAccess
 * that keeps its data in Postgres depends on this, never on the driver itself.
 */
export class DatabaseUtility extends Utility.Contract<
  DatabaseUtility,
  { readonly drizzle: EffectPgDatabase }
>()("@h4hkit/skippy-database-utility-contract/database-utility") {}
