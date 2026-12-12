import "@tanstack/react-start/server-only";
import { DeliveryJob } from "@h4hkit/skippy-delivery-manager-contract";
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import { FormattingEngineLive } from "@h4hkit/skippy-formatting-engine";
import { IdUtilityNanoid } from "@h4hkit/skippy-id-utility";
import { MessageAccessPostgres } from "@h4hkit/skippy-message-access-postgres";
import { PunctuationEngineLive } from "@h4hkit/skippy-punctuation-engine";
import { QueueUtilityPostgres } from "@h4hkit/skippy-queue-utility-postgres";
import { Client, Job, RuntimeLayer } from "@h4hkit/service-ifx";
import { WelcomeManagerLive } from "@h4hkit/skippy-welcome-manager";
import { Effect, Exit, Layer } from "effect";

/** The implementations this app chooses for each contract the managers need. */
const Implementations = Layer.mergeAll(
  FormattingEngineLive,
  PunctuationEngineLive,
  IdUtilityNanoid,
  MessageAccessPostgres,
  Job.client(DeliveryJob).pipe(Layer.provide(QueueUtilityPostgres)),
);

/**
 * The app's single runtime. Server functions are clients: through it they can call only managers.
 * `DeliveryManager` is not here; it runs in the worker, reached through `DeliveryJob`.
 */
const client = Client.runtime(
  WelcomeManagerLive.pipe(
    Layer.provide(Implementations),
    Layer.provide(DatabaseUtilityPostgres),
    Layer.provideMerge(RuntimeLayer),
  ),
);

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
