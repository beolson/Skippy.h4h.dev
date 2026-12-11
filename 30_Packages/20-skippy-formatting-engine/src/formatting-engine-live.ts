import { FormattingEngine, FormattingError } from "@h4hkit/skippy-formatting-engine-contract";
import { PunctuationEngine } from "@h4hkit/skippy-punctuation-engine-contract";
import { Engine } from "@h4hkit/skippy-service-ifx";
import { Effect } from "effect";

const maxLength = 50;

/** Validates the name and builds the greeting. Calls `PunctuationEngine`: an engine calling an engine. */
export const FormattingEngineLive = Engine.layer(
  FormattingEngine,
  Effect.gen(function* () {
    const punctuation = yield* PunctuationEngine;
    return {
      format: Effect.fn("FormattingEngine.format")(function* (name: string) {
        const trimmed = name.trim();
        if (trimmed.length === 0) {
          return yield* new FormattingError({ name, reason: "The name is blank." });
        }
        if (trimmed.length > maxLength) {
          return yield* new FormattingError({
            name,
            reason: `The name is over ${maxLength} characters.`,
          });
        }
        return yield* punctuation.punctuate(`Hello, ${trimmed}`);
      }),
    };
  }),
);
