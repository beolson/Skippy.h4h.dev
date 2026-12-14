import {
  type AnyPgColumn,
  bigint,
  integer,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const shop = pgSchema("shop");

// Right: a lookup numbers its own rows, and needs no audit columns.
export const statuses = shop.table("statuses", {
  id: smallint().primaryKey(),
  code: text().notNull().unique(),
});

// Right: an identity key, the audit columns, and foreign keys on the columns that refer to rows.
export const people = shop.table("people", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  externalId: text("external_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  createdBy: bigint("created_by", { mode: "number" }).references((): AnyPgColumn => people.id),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  updatedBy: bigint("updated_by", { mode: "number" }).references((): AnyPgColumn => people.id),
});

// Right: a link table, keyed by its foreign keys.
export const friends = shop.table(
  "friends",
  {
    personId: bigint("person_id", { mode: "number" })
      .notNull()
      .references(() => people.id),
    friendId: bigint("friend_id", { mode: "number" })
      .notNull()
      .references(() => people.id),
  },
  (table) => [primaryKey({ columns: [table.personId, table.friendId] })],
);

// Wrong: a text key, and a uuid one.
export const tags = shop.table("tags", { name: text().primaryKey() });
export const carts = shop.table("carts", { id: uuid().primaryKey().defaultRandom() });

// Wrong: an integer key the database doesn't number; no audit columns; a row id without a key.
export const orders = shop.table("orders", {
  id: integer().primaryKey(),
  personId: bigint("person_id", { mode: "number" }),
});

// Wrong: an identity key without the audit columns, and created_by without a key.
export const notes = shop.table("notes", {
  id: bigint({ mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  createdBy: bigint("created_by", { mode: "number" }),
});
