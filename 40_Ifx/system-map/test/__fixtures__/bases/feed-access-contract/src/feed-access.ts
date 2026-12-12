import { ResourceAccess } from "@h4hkit/service-ifx";
import type { Effect } from "effect";

/** News feeds: pulled from their source, kept in Postgres. */
export class FeedAccess extends ResourceAccess.Contract<
  FeedAccess,
  {
    pull(url: string): Effect.Effect<number>;
    list(): Effect.Effect<ReadonlyArray<string>>;
  }
>()("@bases/feed-access-contract/feed-access") {}
