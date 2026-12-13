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
  uniqueIndex,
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

/**
 * The household's members. There is one household, so every member is in it. A member who signs in
 * is bound to an Entra user (a B2B guest, or a member of the tenant); one without an email can't
 * sign in. A removed member's row stays, because events and their history refer to it.
 */
export const members = user.table(
  "members",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    displayName: text("display_name").notNull(),
    // The invited email. Cleared on removal.
    email: text(),
    // The Entra user (oid) the member signs in as; `dev:<email>` without Graph. Kept on removal,
    // so sign-in can tell a removed member from a stranger.
    entraObjectId: text("entra_object_id").unique(),
    role: text({ enum: ["manager", "member"] })
      .notNull()
      .default("member"),
    color: text().notNull(),
    status: text({ enum: ["active", "removed"] })
      .notNull()
      .default("active"),
    invitedAt: timestamp("invited_at", { withTimezone: true }),
    signedInAt: timestamp("signed_in_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: bigint("created_by", { mode: "number" }).references((): AnyPgColumn => members.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: bigint("updated_by", { mode: "number" }).references((): AnyPgColumn => members.id),
  },
  (table) => [
    // No two active members share an email, whatever its case.
    uniqueIndex("members_active_email")
      .on(sql`lower(${table.email})`)
      .where(sql`${table.status} = 'active'`),
  ],
);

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
    status: text({ enum: ["connected", "failed", "removing", "disconnected"] }).notNull(),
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
