import { FormattingEngine, FormattingError } from "@h4hkit/skippy-formatting-engine-contract";
import { Engine } from "@h4hkit/service-ifx";
import { Effect } from "effect";

const maxLength = 50;

/** Validates the name and builds the greeting, without its closing punctuation. */
export const FormattingEngineLive = Engine.succeed(FormattingEngine, {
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
    return `Hello, ${trimmed}`;
  }),
});
