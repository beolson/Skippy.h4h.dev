import { DatabaseUtility } from "@bases/database-utility-contract";
import { FeedAccessBase } from "@bases/feed-access-base";
import { FeedAccess } from "@bases/feed-access-contract";
import { HttpUtility } from "@bases/http-utility-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { type Context, Effect } from "effect";

/** RSS: fetched over HTTP. Takes a dependency of its own, and passes the database up. */
class RssFeed extends FeedAccessBase {
  constructor(
    database: EffectPgDatabase,
    private readonly http: Context.Service.Shape<typeof HttpUtility>,
  ) {
    super(database);
  }

  protected fetchTitles(url: string) {
    return Effect.map(this.http.get(url), (xml) => xml.split("\n"));
  }
}

export const FeedAccessRss = ResourceAccess.layer(
  FeedAccess,
  Effect.gen(function* () {
    const { drizzle: db } = yield* DatabaseUtility;
    const http = yield* HttpUtility;
    return new RssFeed(db, http);
  }),
);
