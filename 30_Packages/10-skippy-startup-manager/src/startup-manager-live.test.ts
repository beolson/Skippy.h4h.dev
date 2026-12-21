import { QueueError, QueueUtility } from "@h4hkit/skippy-queue-utility-contract";
import { CalendarAccessSchedule } from "@h4hkit/skippy-calendar-access-contract";
import { KitchenAccessGroceries } from "@h4hkit/skippy-kitchen-access-contract";
import { StorageUtility } from "@h4hkit/skippy-storage-utility-contract";
import { TodoAccessTodos } from "@h4hkit/skippy-todo-access-contract";
import { type AnyContract, ResourceAccess, Utility } from "@h4hkit/service-ifx";
import { UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { StartupManager } from "@h4hkit/skippy-startup-manager-contract";
import { Effect, Layer } from "effect";
import { expect, test } from "vite-plus/test";
import { StartupManagerLive } from "./startup-manager-live";

// A stand-in for the queue implementations, which this package must not depend on.
const queueStub = (migrate: Effect.Effect<void, QueueError>) =>
  Utility.succeed(QueueUtility, {
    migrate: () => migrate,
    offer: () => Effect.succeed(""),
    take: () => Effect.never,
  });

// Stand-ins for the access packages: only migrate is called at startup.
const unused = () => Effect.die("not called at startup");
const accessStub = <Self, Shape>(
  contract: AnyContract<"resource-access", Self, Shape>,
  steps: Array<string>,
  name: string,
) =>
  ResourceAccess.succeed(
    contract,
    new Proxy(
      {},
      {
        get: (_, key) =>
          key === "migrate" ? () => Effect.sync(() => void steps.push(name)) : unused,
      },
    ) as Shape,
  );

const start = (queues: Layer.Layer<QueueUtility>, steps: Array<string> = []) =>
  Effect.runPromise(
    StartupManager.use((m) => Effect.exit(m.start())).pipe(
      Effect.provide(
        StartupManagerLive.pipe(
          Layer.provide([
            queues,
            accessStub(UserAccessMembers, steps, "users"),
            accessStub(CalendarAccessSchedule, steps, "calendar"),
            accessStub(KitchenAccessGroceries, steps, "kitchen"),
            accessStub(TodoAccessTodos, steps, "todos"),
            Utility.succeed(StorageUtility, {
              migrate: () => Effect.sync(() => void steps.push("bucket")),
              put: unused,
              get: unused,
            }),
          ]),
        ),
      ),
    ),
  );

test("migrates users, the calendar, the photo bucket, the kitchen and the todos, then the job queues", async () => {
  const steps: Array<string> = [];
  const exit = await start(queueStub(Effect.sync(() => void steps.push("queues"))), steps);
  expect(exit._tag).toBe("Success");
  expect(steps).toEqual(["users", "calendar", "bucket", "kitchen", "todos", "queues"]);
});

test("a failed step stops startup, and says which step failed", async () => {
  const exit = await start(queueStub(Effect.fail(new QueueError({ message: "no queue table" }))));
  expect(exit).toMatchObject({
    _tag: "Failure",
    cause: {
      reasons: [
        { error: { _tag: "StartupFailed", step: "migrate job queues", message: "no queue table" } },
      ],
    },
  });
});
