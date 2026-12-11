import { DeliveryManager, DeliveryUnavailable } from "@h4hkit/skippy-delivery-manager-contract";
import { MessageAccess } from "@h4hkit/skippy-message-access-contract";
import { Manager } from "@h4hkit/skippy-service-ifx";
import { Effect, Schema } from "effect";
import { Activity, DurableClock, Workflow } from "effect/workflow";

/** How long delivery takes. A durable sleep: it survives the worker restarting. */
export const deliveryDelay = "5 seconds";

const Delivery = Workflow.make("delivery", {
  payload: { messageId: Schema.String },
  idempotencyKey: ({ messageId }) => messageId,
  error: DeliveryUnavailable,
});

/** `DeliveryManager` as a durable workflow: wait, then mark the message delivered. */
export const DeliveryManagerWorkflow = Manager.workflow(DeliveryManager, {
  workflow: Delivery,
  body: ({ messageId }) =>
    Effect.gen(function* () {
      yield* DurableClock.sleep({ name: "in-transit", duration: deliveryDelay });
      yield* Activity.make({
        name: "mark-delivered",
        error: DeliveryUnavailable,
        execute: MessageAccess.use((access) => access.markDelivered(messageId)).pipe(
          Effect.mapError((cause) => new DeliveryUnavailable({ message: cause.message })),
        ),
      });
    }),
  make: (handle) => ({
    deliver: (messageId) => handle.execute({ messageId }),
  }),
});
