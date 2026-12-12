import "@tanstack/react-start/server-only";
import { Client, RuntimeLayer } from "@h4hkit/service-ifx";
import { Effect, Exit, Layer } from "effect";

/**
 * The managers this app calls, with the implementations it chooses for each contract they need.
 * Add them here as they are built, for example:
 *
 * ```ts
 * const Managers = OrderManagerLive.pipe(
 *   Layer.provide([PricingEngineLive, OrderAccessPostgres]),
 *   Layer.provide(Job.client(FulfillmentJob).pipe(Layer.provide(Job.queueFrom(QueueUtility)))),
 *   Layer.provide(QueueUtilityPostgres),
 *   Layer.provide(DatabaseUtilityPostgres),
 * );
 * ```
 */
const Managers = Layer.empty;

/** The app's single runtime. Server functions are clients: through it they can call only managers. */
const client = Client.runtime(Managers.pipe(Layer.provideMerge(RuntimeLayer)));

/** What the browser is told when a server function fails in a way it doesn't handle. */
export class ServerFunctionFailed extends Error {
  constructor() {
    super("Something went wrong. Please try again.");
    this.name = "ServerFunctionFailed";
  }
}

/**
 * Runs a server function's effect. Failures it doesn't handle itself are logged here, with their
 * whole cause, and reach the browser only as `ServerFunctionFailed`, so no internal detail (an
 * error from the database, a stack) leaves the server.
 */
export const run: typeof client.run = async (effect) => {
  const exit = await client.runExit(effect);
  if (Exit.isSuccess(exit)) return exit.value;
  await client.run(Effect.logError("A server function failed", exit.cause));
  throw new ServerFunctionFailed();
};
