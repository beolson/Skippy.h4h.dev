import { DatabaseUtility } from "@bases/database-utility-contract";
import { FeedAccessBase } from "@bases/feed-access-base";
import { FeedAccess } from "@bases/feed-access-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { Effect } from "effect";

/** Atom: inherits the base's constructor, and overrides `list` to call the base's. */
class AtomFeed extends FeedAccessBase {
  protected fetchTitles(_url: string) {
    return Effect.succeed([]);
  }

  override list() {
    return Effect.map(super.list(), (titles) => titles.toSorted());
  }
}

export const FeedAccessAtom = ResourceAccess.layer(
  FeedAccess,
  Effect.map(DatabaseUtility, ({ drizzle: db }) => new AtomFeed(db)),
);
