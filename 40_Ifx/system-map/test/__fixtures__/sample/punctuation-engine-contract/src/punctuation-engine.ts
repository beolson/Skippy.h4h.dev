import { Engine } from "@h4hkit/service-ifx";
import type { Effect } from "effect";

/** Ends a sentence with the right punctuation. */
export class PunctuationEngine extends Engine.Contract<
  PunctuationEngine,
  { punctuate(sentence: string): Effect.Effect<string> }
>()("@sample/punctuation-engine-contract/punctuation-engine") {}
