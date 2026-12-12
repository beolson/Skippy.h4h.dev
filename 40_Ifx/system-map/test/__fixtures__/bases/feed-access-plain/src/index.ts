import { DatabaseUtility } from "@bases/database-utility-contract";
import { FeedAccess } from "@bases/feed-access-contract";
import { HttpUtility } from "@bases/http-utility-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { Effect } from "effect";

// Each operation is a local constant, named in the returned object's shorthand.
export const FeedAccessShorthand = ResourceAccess.layer(
  FeedAccess,
  Effect.gen(function* () {
    const http = yield* HttpUtility;
    const database = yield* DatabaseUtility;
    const pull = (url: string) => Effect.map(http.get(url), (body) => body.length);
    const list = () => Effect.sync(() => [String(database.drizzle)]);
    return { pull, list };
  }),
);

// A factory in the package builds the service.
const make = (http: HttpUtility["Service"], database: DatabaseUtility["Service"]) => ({
  pull: (url: string) => Effect.map(http.get(url), (body) => body.length),
  list: () => Effect.sync(() => [String(database.drizzle)]),
});

export const FeedAccessFactory = ResourceAccess.layer(
  FeedAccess,
  Effect.gen(function* () {
    return make(yield* HttpUtility, yield* DatabaseUtility);
  }),
);
