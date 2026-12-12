import { integer, pgSchema, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const authors = pgTable("authors", {
  id: uuid().primaryKey().defaultRandom(),
  email: text().notNull().unique(),
  name: text("display_name"),
});

export const posts = pgTable("posts", (t) => ({
  id: t.integer().primaryKey(),
  authorId: uuid("author_id")
    .notNull()
    .references(() => authors.id),
  state: text({ enum: ["draft", "published"] }).notNull(),
  views: integer().notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
}));

export const archive = pgSchema("archive");

/** In a schema of its own, with a key into the default one. */
export const archived = archive.table("archived", {
  postId: integer("post_id")
    .primaryKey()
    .references(() => posts.id),
});
