import { Job, Manager } from "@h4hkit/service-ifx";
import { type Effect, Schema } from "effect";

/**
 * A message could not be delivered because something the manager relies on failed. `cause` is the
 * underlying error, for logs and traces only.
 */
export class DeliveryUnavailable extends Schema.TaggedError<DeliveryUnavailable>()(
  "DeliveryUnavailable",
  { message: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {}

/** Delivers pending messages, later. Other managers reach it only through `DeliveryJob`. */
export class DeliveryManager extends Manager.Contract<
  DeliveryManager,
  { deliver(messageId: string): Effect.Effect<void, DeliveryUnavailable> }
>()("@h4hkit/skippy-delivery-manager-contract/delivery-manager") {}

/** The queued call to `DeliveryManager.deliver`. */
export const DeliveryJob = Job.make("delivery", {
  payload: { messageId: Schema.String },
});
