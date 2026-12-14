import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";
import { accountScopes, accounts, members } from "./schema";
import { type AccountRow, accessError, toAccount } from "./shared";

/**
 * The user module's storage that its services share: the database, reading accounts with their
 * scopes, and the steps more than one service takes. Each service holds a store of its own; it
 * holds nothing but the database handle. Private to the package.
 */
export class UserStore {
  constructor(readonly db: EffectPgDatabase) {}

  /** The accounts' rows, each with its scopes, in the order given. */
  withScopes(rows: ReadonlyArray<AccountRow>) {
    const db = this.db;
    return Effect.gen(function* () {
      if (rows.length === 0) return [];
      const scopeRows = yield* db
        .select({ accountId: accountScopes.accountId, scope: accountScopes.scope })
        .from(accountScopes)
        .where(
          inArray(
            accountScopes.accountId,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(asc(accountScopes.scope));
      return rows.map((row) =>
        toAccount(
          row,
          scopeRows.filter((each) => each.accountId === row.id).map((each) => each.scope),
        ),
      );
    });
  }

  findAccount(accountId: number) {
    return Effect.gen({ self: this }, function* () {
      const rows = yield* this.db.select().from(accounts).where(eq(accounts.id, accountId));
      const [account] = yield* this.withScopes(rows);
      return Option.fromUndefinedOr(account);
    });
  }

  /**
   * Frees an Entra user held by a removed member, so a new member can be bound to them: someone
   * removed and invited again, or a bootstrap manager who signs in after being removed. The
   * removed member keeps their name and color for old events' tags.
   */
  release(objectId: string) {
    return this.db
      .update(members)
      .set({ entraObjectId: null })
      .where(and(eq(members.entraObjectId, objectId), eq(members.status, "removed")))
      .pipe(Effect.mapError(accessError("The member could not be read.")));
  }

  /**
   * Wipes the accounts' credentials and scopes, and sets their status: syncing stops at once. Run
   * it in the caller's transaction.
   */
  wipeCredentials(
    tx: Transaction,
    accountIds: ReadonlyArray<number>,
    status: AccountRow["status"],
    now: Date,
    actorId?: number,
  ) {
    return Effect.gen(function* () {
      if (accountIds.length === 0) return [];
      const ids = [...accountIds];
      yield* tx.delete(accountScopes).where(inArray(accountScopes.accountId, ids));
      return yield* tx
        .update(accounts)
        .set({
          status,
          secretCiphertext: null,
          updatedAt: now,
          ...(actorId === undefined ? {} : { updatedBy: actorId }),
        })
        .where(inArray(accounts.id, ids))
        .returning();
    });
  }
}

/** A transaction on the store's database. */
export type Transaction = Parameters<Parameters<EffectPgDatabase["transaction"]>[0]>[0];
