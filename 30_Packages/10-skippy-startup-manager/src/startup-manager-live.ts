import { CalendarAccessSchedule } from "@h4hkit/skippy-calendar-access-contract";
import { KitchenAccessGroceries } from "@h4hkit/skippy-kitchen-access-contract";
import { Manager } from "@h4hkit/service-ifx";
import { QueueUtility } from "@h4hkit/skippy-queue-utility-contract";
import { StorageUtility } from "@h4hkit/skippy-storage-utility-contract";
import { StartupFailed, StartupManager } from "@h4hkit/skippy-startup-manager-contract";
import { TodoAccessTodos } from "@h4hkit/skippy-todo-access-contract";
import { UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { Effect } from "effect";

/**
 * Runs the startup steps in order. The sequence is this manager's volatility: add a step here,
 * where it belongs. Each ResourceAccess with storage has a step that calls its `migrate()`, before
 * the job queues. The user module goes before the calendar module, whose tables refer to its members and
 * accounts. The calendar module's tables are migrated by its schedule service, and the kitchen's by
 * its groceries service; the photo bucket is made before them. The todo module's tables, by its
 * todos service, refer to the members.
 */
export const StartupManagerLive = Manager.layer(
  StartupManager,
  Effect.gen(function* () {
    const userMembers = yield* UserAccessMembers;
    const calendar = yield* CalendarAccessSchedule;
    const kitchen = yield* KitchenAccessGroceries;
    const todo = yield* TodoAccessTodos;
    const storage = yield* StorageUtility;
    const queues = yield* QueueUtility;

    const step = (name: string, run: Effect.Effect<void, { readonly message: string }>) =>
      run.pipe(
        Effect.mapError(
          (cause) => new StartupFailed({ step: name, message: cause.message, cause }),
        ),
        Effect.tap(() => Effect.log(`Startup step done: ${name}`)),
        Effect.withSpan(`StartupManager.step ${name}`),
      );

    return {
      start: Effect.fn("StartupManager.start")(function* () {
        yield* step("migrate users", userMembers.migrate());
        yield* step("migrate calendar", calendar.migrate());
        yield* step("create the photo bucket", storage.migrate());
        yield* step("migrate kitchen", kitchen.migrate());
        yield* step("migrate todos", todo.migrate());
        yield* step("migrate job queues", queues.migrate());
      }),
    };
  }),
);
