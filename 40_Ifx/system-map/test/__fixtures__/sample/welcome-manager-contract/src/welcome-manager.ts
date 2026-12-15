import { Manager } from "@h4hkit/service-ifx";
import { type Effect, Schema } from "effect";

export const Welcome = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  message: Schema.String,
  status: Schema.Literals(["pending", "delivered"]),
});
export type Welcome = typeof Welcome.Type;

/** The name can't be welcomed: it is blank or too long. */
export class InvalidName extends Schema.TaggedError<InvalidName>()("InvalidName", {
  name: Schema.String,
  reason: Schema.String,
}) {}

/**
 * The manager could not complete a request because something it relies on failed. `message` is
 * safe to show; `cause` is the underlying error, for logs and traces only.
 */
export class WelcomeUnavailable extends Schema.TaggedError<WelcomeUnavailable>()(
  "WelcomeUnavailable",
  { message: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {}

/**
 * Welcoming people: the `welcome-manager` module's use cases for greeting and welcoming someone,
 * now or later.
 */
export class WelcomeManagerGreetings extends Manager.Contract<
  WelcomeManagerGreetings,
  {
    /** The greeting for a name, without recording a welcome. */
    greet(name: string): Effect.Effect<string, InvalidName>;
    /** Welcomes right away. */
    welcome(name: string): Effect.Effect<Welcome, InvalidName | WelcomeUnavailable>;
    /** Records a pending welcome and has `DeliveryManager` deliver it later. */
    welcomeLater(name: string): Effect.Effect<Welcome, InvalidName | WelcomeUnavailable>;
  }
>()("@sample/welcome-manager-contract/welcome-manager/greetings") {}

/** The `welcome-manager` module's use case for looking back at the welcomes given. */
export class WelcomeManagerHistory extends Manager.Contract<
  WelcomeManagerHistory,
  {
    recent(): Effect.Effect<ReadonlyArray<Welcome>, WelcomeUnavailable>;
  }
>()("@sample/welcome-manager-contract/welcome-manager/history") {}
