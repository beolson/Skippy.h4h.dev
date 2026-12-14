import { Effect, Layer, Schema } from "effect";
import { Workflow, WorkflowEngine } from "effect/workflow";
import { describe, expect, test } from "vite-plus/test";
import { Engine, Manager, ResourceAccess, Strategy } from "./index";

class FeedAccess extends ResourceAccess.Contract<FeedAccess, { source(): Effect.Effect<string> }>()(
  "test/feed-access",
) {}
class ReadManager extends Manager.Contract<
  ReadManager,
  { read(key: string): Effect.Effect<string>; fallback(): Effect.Effect<string> }
>()("test/read-manager") {}
class RankEngine extends Engine.Contract<RankEngine, { rank(): Effect.Effect<string> }>()(
  "test/rank-engine",
) {}

let built = 0;
const feed = (name: string) =>
  ResourceAccess.layer(
    FeedAccess,
    Effect.sync(() => {
      built++;
      return { source: () => Effect.succeed(name) };
    }),
  );

const Feeds = Strategy.layer(
  FeedAccess,
  { rss: feed("rss"), atom: feed("atom") },
  { default: "rss" },
);

const ReadLive = Manager.layer(
  ReadManager,
  Effect.gen(function* () {
    const feeds = yield* Strategy.of(FeedAccess);
    const fallback = yield* FeedAccess;
    return {
      read: (key: string) =>
        FeedAccess.use((access) => access.source()).pipe(Effect.provide(feeds.select(key))),
      fallback: () => fallback.source(),
    };
  }),
);

describe("Strategy", () => {
  test("chooses an implementation by key, and provides the default as the contract", async () => {
    built = 0;
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const manager = yield* ReadManager;
        return [
          yield* manager.read("atom"),
          yield* manager.read("rss"),
          yield* manager.read("atom"),
          yield* manager.fallback(),
        ];
      }).pipe(Effect.provide(ReadLive.pipe(Layer.provide(Feeds)))),
    );
    expect(result).toEqual(["atom", "rss", "atom", "rss"]);
    // Each implementation is built once, and kept.
    expect(built).toBe(2);
  });

  test("without a default, only the strategy is provided: every caller chooses", async () => {
    const Choosing = Strategy.layer(FeedAccess, { rss: feed("rss"), atom: feed("atom") });
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const feeds = yield* Strategy.of(FeedAccess);
        return yield* FeedAccess.use((access) => access.source()).pipe(
          Effect.provide(feeds.select("atom")),
        );
      }).pipe(Effect.provide(Choosing)),
    );
    expect(result).toBe("atom");
    // @ts-expect-error the contract itself isn't provided
    Effect.provide(Effect.asVoid(FeedAccess), Choosing) satisfies Effect.Effect<void>;
  });

  test("an unknown key is a defect", async () => {
    const exit = await Effect.runPromiseExit(
      Effect.gen(function* () {
        const feeds = yield* Strategy.of(FeedAccess);
        return yield* FeedAccess.use((access) => access.source()).pipe(
          Effect.provide(feeds.select("json")),
        );
      }).pipe(Effect.provide(Feeds)),
    );
    expect(exit._tag).toBe("Failure");
  });

  test("depending on a strategy is checked like depending on its contract", () => {
    Engine.layer(
      RankEngine,
      // @ts-expect-error Engine may not depend on ResourceAccess, through a strategy either
      Effect.as(Strategy.of(FeedAccess), { rank: () => Effect.succeed("") }),
    );
    expect(Strategy.of(FeedAccess)).toBe(Strategy.of(FeedAccess));
  });
});

class SyncManager extends Manager.Contract<
  SyncManager,
  { sync(): Effect.Effect<string>; source(): Effect.Effect<string> }
>()("test/sync-manager") {}

const Sync = Workflow.make("test-sync", {
  payload: { id: Schema.String },
  success: Schema.String,
  idempotencyKey: ({ id }) => id,
});

describe("Manager.workflow", () => {
  test("make can be an effect that takes dependencies, checked by the manager rules", async () => {
    const live = Manager.workflow(SyncManager, {
      workflow: Sync,
      body: ({ id }) => Effect.succeed(`synced ${id}`),
      make: (handle) =>
        Effect.map(FeedAccess, (feeds) => ({
          sync: () => handle.execute({ id: "a" }),
          source: () => feeds.source(),
        })),
    });
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const manager = yield* SyncManager;
        return [yield* manager.sync(), yield* manager.source()];
      }).pipe(Effect.provide(live.pipe(Layer.provide([feed("rss"), WorkflowEngine.layerMemory])))),
    );
    expect(result).toEqual(["synced a", "rss"]);

    Manager.workflow(SyncManager, {
      workflow: Sync,
      body: ({ id }) => Effect.succeed(id),
      make: (handle) =>
        // @ts-expect-error Manager may not depend on Manager
        Effect.map(ReadManager, () => ({
          sync: () => handle.execute({ id: "a" }),
          source: () => Effect.succeed(""),
        })),
    });
  });
});
