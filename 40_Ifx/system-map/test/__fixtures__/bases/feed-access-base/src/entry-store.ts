import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { entries } from "./schema";

/** A store the package's services hold: its tables are followed through `this.entries.store`. */
export class EntryStore {
  constructor(private readonly db: EffectPgDatabase) {}

  store(titles: ReadonlyArray<string>) {
    return this.db.insert(entries).values(titles.map((title) => ({ title })));
  }
}
