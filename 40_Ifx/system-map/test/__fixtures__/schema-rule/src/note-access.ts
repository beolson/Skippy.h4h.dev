import { ResourceAccess } from "@h4hkit/service-ifx";
import { pgSchema, pgTable, text } from "drizzle-orm/pg-core";
import { Effect } from "effect";

export class NoteAccess extends ResourceAccess.Contract<
  NoteAccess,
  { count(): Effect.Effect<number> }
>()("fixture/note-access") {}

export const NoteAccessLive = ResourceAccess.succeed(NoteAccess, {
  count: () => Effect.succeed(0),
});

// Right: NoteAccess's own schema, named after it.
const note = pgSchema("note");
export const notes = note.table("notes", { id: text().primaryKey() });

// Wrong: the public schema.
export const drafts = pgTable("drafts", { id: text().primaryKey() });

// Wrong: another access's schema.
const other = pgSchema("other");
export const tags = other.table("tags", { id: text().primaryKey() });
