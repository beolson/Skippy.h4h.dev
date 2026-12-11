import { FormattingEngine } from "@h4hkit/skippy-formatting-engine-contract";
import { PunctuationEngine } from "@h4hkit/skippy-punctuation-engine-contract";
import { Engine } from "@h4hkit/skippy-service-ifx";
import { Effect, Layer } from "effect";
import { expect, test } from "vite-plus/test";
import { FormattingEngineLive } from "./formatting-engine-live";

// A stand-in for the punctuation-engine package, which this package must not depend on.
const PunctuationStub = Engine.succeed(PunctuationEngine, {
  punctuate: (sentence) => Effect.succeed(`${sentence}!`),
});

const layer = FormattingEngineLive.pipe(Layer.provide(PunctuationStub));
const run = <A, E>(f: (engine: FormattingEngine["Service"]) => Effect.Effect<A, E>) =>
  Effect.runPromise(FormattingEngine.use(f).pipe(Effect.provide(layer)));

test("greets a trimmed name", async () => {
  await expect(run((engine) => engine.format("  world "))).resolves.toBe("Hello, world!");
});

test("rejects a blank name", async () => {
  const error = await run((engine) => Effect.flip(engine.format("   ")));
  expect(error.reason).toBe("The name is blank.");
});
