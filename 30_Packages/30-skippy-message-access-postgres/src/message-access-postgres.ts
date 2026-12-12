import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { MessageAccess, MessageAccessError } from "@h4hkit/skippy-message-access-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { desc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { Effect } from "effect";
import { withMigrationsFolder } from "./migrations";
import { messages } from "./schema";

// The driver's error stays in `cause`, for logs and traces; callers see only what failed.
const accessError = (operation: string) => (cause: unknown) =>
  new MessageAccessError({ message: `Messages could not be ${operation}.`, cause });

/** `MessageAccess` in Postgres, through `DatabaseUtility`. */
export const MessageAccessPostgres = ResourceAccess.layer(
  MessageAccess,
  Effect.gen(function* () {
    const { drizzle: db } = yield* DatabaseUtility;
    return {
      migrate: Effect.fn("MessageAccess.migrate")(function* () {
        yield* withMigrationsFolder((migrationsFolder) => migrate(db, { migrationsFolder })).pipe(
          Effect.mapError(accessError("migrated")),
        );
      }),
      store: Effect.fn("MessageAccess.store")(function* (message) {
        yield* db
          .insert(messages)
          .values(message)
          .onConflictDoUpdate({ target: messages.id, set: message })
          .pipe(Effect.mapError(accessError("stored")));
      }),
      markDelivered: Effect.fn("MessageAccess.markDelivered")(function* (id: string) {
        yield* db
          .update(messages)
          .set({ status: "delivered" })
          .where(eq(messages.id, id))
          .pipe(Effect.mapError(accessError("updated")));
      }),
      listRecent: Effect.fn("MessageAccess.listRecent")(function* (limit: number) {
        return yield* db
          .select({
            id: messages.id,
            recipient: messages.recipient,
            text: messages.text,
            status: messages.status,
          })
          .from(messages)
          .orderBy(desc(messages.storedAt))
          .limit(limit)
          .pipe(Effect.mapError(accessError("read")));
      }),
    } satisfies MessageAccess["Service"];
  }),
);
