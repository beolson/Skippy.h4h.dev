import { Engine } from "@h4hkit/service-ifx";
import { Effect, Schema } from "effect";

export class GreetingError extends Schema.TaggedError<GreetingError>()("GreetingError", {
  reason: Schema.String,
}) {}

export const Greeting = Schema.Struct({ text: Schema.String });
export type Greeting = typeof Greeting.Type;

export interface GreetingOptions {
  readonly loud: boolean;
}

export class GreetingEngine extends Engine.Contract<
  GreetingEngine,
  { greet(name: string): Effect.Effect<Greeting, GreetingError> }
>()("fixture/greeting-engine") {}

export const GreetingEngineLive = Engine.succeed(GreetingEngine, {
  greet: (name) => Effect.succeed({ text: `Hello, ${name}` }),
});
