import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { entries } from "./schema";

/**
 * A store the package's services hold: its tables are followed through `this.entries.store`, and
 * through its own `this.insert`, where `this` is the store, not the implementation.
 */
export class EntryStore {
  constructor(private readonly db: EffectPgDatabase) {}

  store(titles: ReadonlyArray<string>) {
    return this.insert(titles.map((title) => ({ title })));
  }

  private insert(rows: ReadonlyArray<{ title: string }>) {
    return this.db.insert(entries).values([...rows]);
  }
}
