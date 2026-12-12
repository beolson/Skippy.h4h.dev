import { ResourceAccess } from "@h4hkit/service-ifx";
import { FeedAccess } from "@bases/feed-access-contract";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { type Context, Effect } from "effect";
import { normalize } from "./normalize";
import { entries } from "./schema";

/** What every feed shares: storing and listing entries. Subclasses fetch them. */
export abstract class FeedAccessBase
  extends ResourceAccess.Base(FeedAccess)
  implements Context.Service.Shape<typeof FeedAccess>
{
  constructor(protected readonly db: EffectPgDatabase) {
    super();
  }

  /** The source's entry titles. */
  protected abstract fetchTitles(url: string): Effect.Effect<ReadonlyArray<string>>;

  pull(url: string) {
    return Effect.gen({ self: this }, function* () {
      const titles = yield* this.fetchTitles(url);
      yield* this.store(titles.map(normalize)).pipe(Effect.orDie);
      return titles.length;
    });
  }

  list() {
    return this.db
      .select({ title: entries.title })
      .from(entries)
      .pipe(
        Effect.map((rows) => rows.map((row) => row.title)),
        Effect.orDie,
      );
  }

  private store(titles: ReadonlyArray<string>) {
    return this.db.insert(entries).values(titles.map((title) => ({ title })));
  }
}
