import { pgSchema, text } from "drizzle-orm/pg-core";

export const feed = pgSchema("feed");

export const entries = feed.table("entries", {
  title: text().primaryKey(),
});
