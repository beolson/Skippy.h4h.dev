import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const messages = pgTable("messages", {
  id: text().primaryKey(),
  recipient: text().notNull(),
  text: text().notNull(),
  status: text({ enum: ["pending", "delivered"] }).notNull(),
  storedAt: timestamp("stored_at", { withTimezone: true }).notNull().defaultNow(),
});
