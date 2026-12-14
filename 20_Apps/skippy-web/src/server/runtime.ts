import "@tanstack/react-start/server-only";
import {
  AccountManagerLinksLive,
  AccountManagerMembersLive,
  AccountManagerSessionLive,
} from "@h4hkit/skippy-account-manager";
import { CalendarAccessApple } from "@h4hkit/skippy-calendar-access-apple";
import { CalendarAccess } from "@h4hkit/skippy-calendar-access-contract";
import { CalendarAccessGoogle } from "@h4hkit/skippy-calendar-access-google";
import {
  CalendarManagerCalendarsLive,
  CalendarManagerEventsLive,
} from "@h4hkit/skippy-calendar-manager";
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import {
  RemoveAccountJob,
  RemoveMemberJob,
  SyncAccountJob,
} from "@h4hkit/skippy-integration-manager-contract";
import { QueueUtility } from "@h4hkit/skippy-queue-utility-contract";
import { QueueUtilityPostgres } from "@h4hkit/skippy-queue-utility-postgres";
import { UserAccessPostgres } from "@h4hkit/skippy-user-access-postgres";
import { Client, Job, RuntimeLayer, Strategy } from "@h4hkit/service-ifx";
import { Effect, Exit, Layer } from "effect";

/** CalendarAccess, chosen per account by its provider; the default for what they all share. */
const Calendar = Strategy.layer(
  CalendarAccess,
  { google: CalendarAccessGoogle, apple: CalendarAccessApple },
  { default: "google" },
);

/** The managers this app calls, with the implementations it chooses for each contract they need. */
const Managers = Layer.mergeAll(
  AccountManagerMembersLive,
  AccountManagerLinksLive,
  AccountManagerSessionLive,
  CalendarManagerCalendarsLive,
  CalendarManagerEventsLive,
).pipe(
  Layer.provide([UserAccessPostgres, Calendar]),
  Layer.provide([
    Job.client(SyncAccountJob),
    Job.client(RemoveAccountJob),
    Job.client(RemoveMemberJob),
  ]),
  Layer.provide(Job.queueFrom(QueueUtility)),
  Layer.provide(QueueUtilityPostgres),
  Layer.provide(DatabaseUtilityPostgres),
);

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
