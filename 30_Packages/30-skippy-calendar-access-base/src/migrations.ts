/// <reference types="vite/client" />
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";

/** The committed migrations in `../drizzle`, bundled at build time (`<folder>` → SQL). */
const files = import.meta.glob<string>("../drizzle/*/migration.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Writes the bundled migrations to a temporary folder for the length of `use`, then removes it. */
export const withMigrationsFolder = <A, E, R>(use: (folder: string) => Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.promise(async () => {
      const folder = await mkdtemp(join(tmpdir(), "calendar-access-migrations-"));
      for (const [path, sql] of Object.entries(files)) {
        const name = path.split("/").at(-2) ?? path;
        await mkdir(join(folder, name));
        await writeFile(join(folder, name, "migration.sql"), sql);
      }
      return folder;
    }),
    use,
    (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
  );
