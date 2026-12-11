import { Engine } from "@h4hkit/skippy-service-ifx";
import { type Effect, Schema } from "effect";

/** The name can't be made into a greeting. */
export class FormattingError extends Schema.TaggedError<FormattingError>()("FormattingError", {
  name: Schema.String,
  reason: Schema.String,
}) {}

/** The rules for turning a name into a greeting. */
export class FormattingEngine extends Engine.Contract<
  FormattingEngine,
  { format(name: string): Effect.Effect<string, FormattingError> }
>()("@h4hkit/skippy-formatting-engine-contract/formatting-engine") {}
