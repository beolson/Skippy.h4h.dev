import { Layer } from "effect";

/**
 * The managers this worker runs, with the implementations it chooses for their dependencies.
 * Add each manager a job or workflow targets, for example
 * `FulfillmentManagerWorkflow.pipe(Layer.provide(OrderAccessPostgres))`.
 */
export const Managers = Layer.empty;

/**
 * The job workers. Each is a client of the manager its job targets, so it may call only managers:
 * `Job.worker(FulfillmentJob, ({ orderId }) => FulfillmentManager.use((m) => m.fulfill(orderId)))`.
 * Merge them with `Layer.mergeAll`.
 */
export const Workers = Layer.empty;
