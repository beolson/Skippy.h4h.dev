import { ResourceAccess } from "@h4hkit/service-ifx";
import { pgSchema, text } from "drizzle-orm/pg-core";
import { Effect } from "effect";

export class PersonAccess extends ResourceAccess.Contract<
  PersonAccess,
  { count(): Effect.Effect<number> }
>()("fixture/person-access") {}

export const PersonAccessLive = ResourceAccess.succeed(PersonAccess, {
  count: () => Effect.succeed(0),
});

// PersonAccess's table, in full.
const person = pgSchema("person");
const people = person.table("people", { id: text().primaryKey(), name: text().notNull() });
people;
