import { Utility } from "@h4hkit/service-ifx";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";

/** The Postgres database, through Drizzle. */
export class DatabaseUtility extends Utility.Contract<
  DatabaseUtility,
  { readonly drizzle: EffectPgDatabase }
>()("@bases/database-utility-contract/database-utility") {}
