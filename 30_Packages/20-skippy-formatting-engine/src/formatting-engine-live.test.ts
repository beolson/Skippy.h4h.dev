import { FormattingEngine } from "@h4hkit/skippy-formatting-engine-contract";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";
import { FormattingEngineLive } from "./formatting-engine-live";

const run = <A, E>(f: (engine: FormattingEngine["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(FormattingEngine.use(f).pipe(Effect.provide(FormattingEngineLive)));

test("greets a trimmed name, leaving punctuation to the caller", async () => {
  await expect(run((engine) => engine.format("  world "))).resolves.toBe("Hello, world");
});

test("rejects a blank name", async () => {
  const error = await run((engine) => Effect.flip(engine.format("   ")));
  expect(error.reason).toBe("The name is blank.");
});
