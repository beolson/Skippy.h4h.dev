import { pgSchema, text, timestamp } from "drizzle-orm/pg-core";

/** MessageAccess keeps its tables in a schema of its own, named after it. */
export const message = pgSchema("message");

export const messages = message.table("messages", {
  id: text().primaryKey(),
  recipient: text().notNull(),
  text: text().notNull(),
  status: text({ enum: ["pending", "delivered"] }).notNull(),
  storedAt: timestamp("stored_at", { withTimezone: true }).notNull().defaultNow(),
});
