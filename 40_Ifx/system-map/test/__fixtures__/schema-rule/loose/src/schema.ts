import { pgSchema, text } from "drizzle-orm/pg-core";

// Wrong: a table in a package that implements no ResourceAccess.
export const strays = pgSchema("loose").table("strays", { id: text().primaryKey() });
