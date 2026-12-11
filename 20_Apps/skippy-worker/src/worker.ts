import { DeliveryJob, DeliveryManager } from "@h4hkit/skippy-delivery-manager-contract";
import { DeliveryManagerWorkflow } from "@h4hkit/skippy-delivery-manager";
import { DatabaseUtility, MessageAccessPostgres } from "@h4hkit/skippy-message-access-postgres";
import { Job } from "@h4hkit/skippy-service-ifx";
import { Layer } from "effect";

/** The managers this worker runs, with the implementations it chooses for their dependencies. */
export const Managers = DeliveryManagerWorkflow.pipe(
  Layer.provide(MessageAccessPostgres.pipe(Layer.provide(DatabaseUtility.layer))),
);

/** Each job worker is a client of the manager the job targets. */
export const Workers = Job.worker(DeliveryJob, ({ messageId }) =>
  DeliveryManager.use((manager) => manager.deliver(messageId)),
);
