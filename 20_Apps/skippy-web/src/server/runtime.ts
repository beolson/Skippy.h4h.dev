import "@tanstack/react-start/server-only";
import {
  AccountManagerLinksLive,
  AccountManagerMembersLive,
  AccountManagerSessionLive,
} from "@h4hkit/skippy-account-manager";
import { CalendarAccessProviderApple } from "@h4hkit/skippy-calendar-access-apple";
import { CalendarAccessProvider } from "@h4hkit/skippy-calendar-access-contract";
import { CalendarAccessProviderGoogle } from "@h4hkit/skippy-calendar-access-google";
import {
  CalendarAccessEventsPostgres,
  CalendarAccessSchedulePostgres,
} from "@h4hkit/skippy-calendar-access-postgres";
import {
  CalendarManagerCalendarsLive,
  CalendarManagerEventsLive,
} from "@h4hkit/skippy-calendar-manager";
import { SyncCalendarsJob } from "@h4hkit/skippy-calendar-manager-contract";
import {
  KitchenAccessGroceriesPostgres,
  KitchenAccessMealsPostgres,
  KitchenAccessRecipesPostgres,
} from "@h4hkit/skippy-kitchen-access-postgres";
import {
  KitchenManagerListLive,
  KitchenManagerPlanLive,
  KitchenManagerRecipesLive,
  KitchenManagerStoresLive,
} from "@h4hkit/skippy-kitchen-manager";
import { StorageUtilityS3 } from "@h4hkit/skippy-storage-utility-s3";
import {
  TodoAccessLedgerPostgres,
  TodoAccessListsPostgres,
  TodoAccessTodosPostgres,
} from "@h4hkit/skippy-todo-access-postgres";
import {
  TodoManagerListsLive,
  TodoManagerRewardsLive,
  TodoManagerTodosLive,
} from "@h4hkit/skippy-todo-manager";
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import { QueueUtility } from "@h4hkit/skippy-queue-utility-contract";
import { QueueUtilityPostgres } from "@h4hkit/skippy-queue-utility-postgres";
import {
  UserAccessAccountsPostgres,
  UserAccessCredentialsPostgres,
  UserAccessMembersPostgres,
} from "@h4hkit/skippy-user-access-postgres";
import { Client, Job, RuntimeLayer, Strategy } from "@h4hkit/service-ifx";
import { Effect, Exit, Layer } from "effect";

/**
 * The calendar module: the provider's side chosen per account by its provider; the schedule and
 * the events, the same for every provider.
 */
const Calendar = Layer.mergeAll(
  Strategy.layer(CalendarAccessProvider, {
    google: CalendarAccessProviderGoogle,
    apple: CalendarAccessProviderApple,
  }),
  CalendarAccessSchedulePostgres,
  CalendarAccessEventsPostgres,
);

/** The kitchen module: groceries, recipes and meals in Postgres, photos in the bucket. */
const Kitchen = Layer.mergeAll(
  KitchenAccessGroceriesPostgres,
  KitchenAccessRecipesPostgres,
  KitchenAccessMealsPostgres,
).pipe(Layer.provide(StorageUtilityS3));

/** The todo module: todos, lists and the ledger in Postgres, photos in the bucket. */
const Todo = Layer.mergeAll(
  TodoAccessTodosPostgres,
  TodoAccessListsPostgres,
  TodoAccessLedgerPostgres,
).pipe(Layer.provide(StorageUtilityS3));

/** The managers this app calls, with the implementations it chooses for each contract they need. */
const Managers = Layer.mergeAll(
  AccountManagerMembersLive,
  AccountManagerLinksLive,
  AccountManagerSessionLive,
  CalendarManagerCalendarsLive,
  CalendarManagerEventsLive,
  KitchenManagerListLive,
  KitchenManagerStoresLive,
  KitchenManagerRecipesLive,
  KitchenManagerPlanLive,
  TodoManagerTodosLive,
  TodoManagerListsLive,
  TodoManagerRewardsLive,
).pipe(
  Layer.provide([
    UserAccessMembersPostgres,
    UserAccessAccountsPostgres,
    UserAccessCredentialsPostgres,
    Calendar,
    Kitchen,
    Todo,
  ]),
  Layer.provide(Job.client(SyncCalendarsJob)),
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
