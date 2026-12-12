/** Needs `DB_URI` (for example from a running `just dev`); skipped without it. */
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import { QueueUtility } from "@h4hkit/skippy-queue-utility-contract";
import { Effect, Layer } from "effect";
import { expect, test } from "vite-plus/test";
import { QueueUtilityPostgres } from "./queue-utility-postgres";

test.skipIf(process.env["DB_URI"] === undefined)(
  "migrates, queues and hands out an item",
  async () => {
    const name = `test-${crypto.randomUUID()}`;
    const taken = await Effect.runPromise(
      Effect.gen(function* () {
        const queue = yield* QueueUtility;
        yield* queue.migrate();
        yield* queue.offer(name, { n: 1 });
        let item: unknown;
        yield* queue.take(name, (each) => Effect.sync(() => void (item = each)));
        return item;
      }).pipe(
        Effect.timeout("10 seconds"),
        Effect.provide(QueueUtilityPostgres.pipe(Layer.provide(DatabaseUtilityPostgres))),
      ),
    );
    expect(taken).toEqual({ n: 1 });
  },
);
