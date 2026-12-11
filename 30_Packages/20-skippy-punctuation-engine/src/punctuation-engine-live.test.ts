import { PunctuationEngine } from "@h4hkit/skippy-punctuation-engine-contract";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";
import { PunctuationEngineLive } from "./punctuation-engine-live";

const punctuate = (sentence: string) =>
  Effect.runPromise(
    PunctuationEngine.use((engine) => engine.punctuate(sentence)).pipe(
      Effect.provide(PunctuationEngineLive),
    ),
  );

test("punctuates short and long sentences, and leaves punctuated ones alone", async () => {
  await expect(punctuate("Hello, world")).resolves.toBe("Hello, world!");
  await expect(punctuate("Hello, " + "x".repeat(40))).resolves.toMatch(/\.$/);
  await expect(punctuate("Hello?")).resolves.toBe("Hello?");
});
