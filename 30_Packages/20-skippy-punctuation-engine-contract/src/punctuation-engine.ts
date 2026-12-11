import { Engine } from "@h4hkit/skippy-service-ifx";
import type { Effect } from "effect";

/** Ends a sentence with the right punctuation. */
export class PunctuationEngine extends Engine.Contract<
  PunctuationEngine,
  { punctuate(sentence: string): Effect.Effect<string> }
>()("@h4hkit/skippy-punctuation-engine-contract/punctuation-engine") {}
