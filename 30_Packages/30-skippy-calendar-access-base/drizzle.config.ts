import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./drizzle",
  // Only this access's schema, with its migration journal in it.
  schemaFilter: ["calendar"],
  migrations: { schema: "calendar" },
});
