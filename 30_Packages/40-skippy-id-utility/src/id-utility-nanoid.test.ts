import { IdUtility } from "@h4hkit/skippy-id-utility-contract";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";
import { IdUtilityNanoid } from "./id-utility-nanoid";

test("makes distinct ids", async () => {
  const [a, b] = await Effect.runPromise(
    IdUtility.use((ids) => Effect.all([ids.next(), ids.next()])).pipe(
      Effect.provide(IdUtilityNanoid),
    ),
  );
  expect(a).toHaveLength(21);
  expect(a).not.toBe(b);
});
