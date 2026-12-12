import { DatabaseUtilityPostgres } from "@sample/database-utility-postgres";
import { DeliveryJob, DeliveryManager } from "@sample/delivery-manager-contract";
import { DeliveryManagerWorkflow } from "@sample/delivery-manager";
import { MessageAccessPostgres } from "@sample/message-access-postgres";
import { Job } from "@h4hkit/service-ifx";
import { Layer } from "effect";

/** The managers this worker runs, with the implementations it chooses for their dependencies. */
export const Managers = DeliveryManagerWorkflow.pipe(
  Layer.provide(MessageAccessPostgres),
  Layer.provide(DatabaseUtilityPostgres),
);

/** Each job worker is a client of the manager the job targets. */
export const Workers = Job.worker(DeliveryJob, ({ messageId }) =>
  DeliveryManager.use((manager) => manager.deliver(messageId)),
);
