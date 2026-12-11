import { WelcomeManager } from "@h4hkit/skippy-welcome-manager-contract";
import { createServerFn } from "@tanstack/react-start";
import { Effect, Schema } from "effect";
import { client } from "./runtime";

const NameInput = Schema.toStandardSchemaV1(Schema.Struct({ name: Schema.String }));

/** The home page: a welcome for the world, and the most recent welcomes. */
export const getHome = createServerFn().handler(() =>
  client.run(
    WelcomeManager.use((manager) =>
      Effect.all({ welcome: manager.welcome("world"), recent: manager.recent() }),
    ),
  ),
);

/** Queues a slow welcome. A bad name is an expected failure, returned rather than thrown. */
export const welcomeLater = createServerFn({ method: "POST" })
  .validator(NameInput)
  .handler(({ data }) =>
    client.run(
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
  client.run(WelcomeManager.use((manager) => manager.recent())),
);
