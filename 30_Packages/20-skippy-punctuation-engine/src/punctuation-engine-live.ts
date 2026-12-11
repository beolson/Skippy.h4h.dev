import { PunctuationEngine } from "@h4hkit/skippy-punctuation-engine-contract";
import { Engine } from "@h4hkit/skippy-service-ifx";
import { Effect } from "effect";

/** Adds an exclamation mark to a short sentence, or a full stop to a long one. */
export const PunctuationEngineLive = Engine.succeed(PunctuationEngine, {
  punctuate: (sentence) =>
    Effect.succeed(
      /[.!?]$/.test(sentence) ? sentence : `${sentence}${sentence.length <= 40 ? "!" : "."}`,
    ),
});
