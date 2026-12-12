import { WelcomeManager } from "@h4hkit/skippy-welcome-manager-contract";
import { createServerFn } from "@tanstack/react-start";
import { Effect, Schema } from "effect";
import { run } from "./runtime";

/** Longer names are rejected here, before they reach the managers. */
const maxNameLength = 200;

const NameInput = Schema.toStandardSchemaV1(
  Schema.Struct({ name: Schema.String.check(Schema.isMaxLength(maxNameLength)) }),
);

/** The home page: a greeting for the world, and the most recent welcomes. It changes nothing. */
export const getHome = createServerFn().handler(() =>
  run(
    WelcomeManager.use((manager) =>
      Effect.all({ greeting: manager.greet("world"), recent: manager.recent() }),
    ),
  ),
);

/** Queues a slow welcome. A bad name is an expected failure, returned rather than thrown. */
export const welcomeLater = createServerFn({ method: "POST" })
  .validator(NameInput)
  .handler(({ data }) =>
    run(
      WelcomeManager.use((manager) => manager.welcomeLater(data.name)).pipe(
        Effect.map((welcome) => ({ ok: true as const, welcome })),
        Effect.catchTag("InvalidName", (error) =>
          Effect.succeed({ ok: false as const, error: error.reason }),
        ),
      ),
    ),
  );

/** The most recent welcomes, for polling while slow ones are delivered. */
export const getRecent = createServerFn().handler(() =>
  run(WelcomeManager.use((manager) => manager.recent())),
);
