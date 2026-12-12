import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  check,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

/** Every table UserAccess owns is in this schema. */
export const user = pgSchema("user");

/**
 * Lookup: where an event or account comes from. Seeded by the migration with (1, local),
 * (2, google), (3, apple). In the user schema, beside accounts, because calendar's tables may
 * refer to user's but not the other way round.
 */
export const providers = user.table("providers", {
  id: smallint().primaryKey(),
  code: text({ enum: ["local", "google", "apple"] })
    .notNull()
    .unique(),
  name: text().notNull(),
});

/** The household's members. There is one household, so every member is in it. */
export const members = user.table("members", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  displayName: text("display_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: bigint("created_by", { mode: "number" }).references((): AnyPgColumn => members.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: bigint("updated_by", { mode: "number" }).references((): AnyPgColumn => members.id),
});

/** A member's linked Google or Apple account. */
export const accounts = user.table(
  "accounts",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    memberId: bigint("member_id", { mode: "number" })
      .notNull()
      .references(() => members.id),
    providerId: smallint("provider_id")
      .notNull()
      .references(() => providers.id),
    label: text().notNull(),
    secretCiphertext: text("secret_ciphertext"),
    status: text({ enum: ["connected", "failed", "removing"] }).notNull(),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: bigint("created_by", { mode: "number" }).references(() => members.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: bigint("updated_by", { mode: "number" }).references(() => members.id),
  },
  (table) => [
    unique("accounts_member_provider").on(table.memberId, table.providerId),
    // Accounts are Google or Apple, never local.
    check("accounts_not_local", sql`${table.providerId} <> 1`),
  ],
);

/** The scopes an account's grant covers, as the provider last reported them. */
export const accountScopes = user.table(
  "account_scopes",
  {
    accountId: bigint("account_id", { mode: "number" })
      .notNull()
      .references(() => accounts.id),
    scope: text().notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.scope] })],
);
