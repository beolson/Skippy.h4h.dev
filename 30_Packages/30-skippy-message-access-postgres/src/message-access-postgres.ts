import { MessageAccess, MessageAccessError } from "@h4hkit/skippy-message-access-contract";
import { ResourceAccess } from "@h4hkit/skippy-service-ifx";
import { desc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { Effect } from "effect";
import { DatabaseUtility } from "./database-utility";
import { withMigrationsFolder } from "./migrations";
import { messages } from "./schema";

const accessError = (cause: unknown) =>
  new MessageAccessError({ message: cause instanceof Error ? cause.message : String(cause) });

/** `MessageAccess` in Postgres, through `DatabaseUtility`. */
export const MessageAccessPostgres = ResourceAccess.layer(
  MessageAccess,
  Effect.gen(function* () {
    const { drizzle: db } = yield* DatabaseUtility;
    return {
      migrate: Effect.fn("MessageAccess.migrate")(function* () {
        yield* withMigrationsFolder((migrationsFolder) => migrate(db, { migrationsFolder })).pipe(
          Effect.mapError(accessError),
        );
      }),
      store: Effect.fn("MessageAccess.store")(function* (message) {
        yield* db
          .insert(messages)
          .values(message)
          .onConflictDoUpdate({ target: messages.id, set: message })
          .pipe(Effect.mapError(accessError));
      }),
      markDelivered: Effect.fn("MessageAccess.markDelivered")(function* (id: string) {
        yield* db
          .update(messages)
          .set({ status: "delivered" })
          .where(eq(messages.id, id))
          .pipe(Effect.mapError(accessError));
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
          .pipe(Effect.mapError(accessError));
      }),
    } satisfies MessageAccess["Service"];
  }),
);
