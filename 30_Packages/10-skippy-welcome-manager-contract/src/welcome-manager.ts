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

/** Welcoming people: the use cases clients call. */
export class WelcomeManager extends Manager.Contract<
  WelcomeManager,
  {
    /** The greeting for a name, without recording a welcome. */
    greet(name: string): Effect.Effect<string, InvalidName>;
    /** Welcomes right away. */
    welcome(name: string): Effect.Effect<Welcome, InvalidName | WelcomeUnavailable>;
    /** Records a pending welcome and has `DeliveryManager` deliver it later. */
    welcomeLater(name: string): Effect.Effect<Welcome, InvalidName | WelcomeUnavailable>;
    recent(): Effect.Effect<ReadonlyArray<Welcome>, WelcomeUnavailable>;
  }
>()("@h4hkit/skippy-welcome-manager-contract/welcome-manager") {}
