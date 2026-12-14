import { UserAccessAccounts } from "@h4hkit/skippy-user-access-contract";
import { asc, eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";
import { accountScopes, accounts } from "./schema";
import { accessError, toAccount } from "./shared";
import type { UserStore } from "./store";

/** `UserAccessAccounts` over the module's store. It never reads a credential. */
export const makeAccounts = (store: UserStore) => {
  const { db } = store;
  return {
    list: Effect.fn("UserAccessAccounts.list")(function* (memberId: number) {
      return yield* db
        .select()
        .from(accounts)
        .where(eq(accounts.memberId, memberId))
        .orderBy(asc(accounts.providerId))
        .pipe(
          Effect.flatMap((rows) => store.withScopes(rows)),
          Effect.mapError(accessError("The member's accounts could not be read.")),
        );
    }),

    get: Effect.fn("UserAccessAccounts.get")(function* (accountId: number) {
      return yield* store
        .findAccount(accountId)
        .pipe(Effect.mapError(accessError("The account could not be read.")));
    }),

    recordFailure: Effect.fn("UserAccessAccounts.recordFailure")(function* (
      accountId: number,
      reason: string,
      at: DateTime.Utc,
    ) {
      yield* db
        .update(accounts)
        .set({ status: "failed", lastError: reason, updatedAt: DateTime.toDateUtc(at) })
        .where(eq(accounts.id, accountId))
        .pipe(Effect.mapError(accessError("The account's failure could not be recorded.")));
    }),

    remove: Effect.fn("UserAccessAccounts.remove")(function* (accountId: number) {
      return yield* db
        .transaction((tx) =>
          Effect.gen(function* () {
            const scopes = yield* tx
              .delete(accountScopes)
              .where(eq(accountScopes.accountId, accountId))
              .returning({ scope: accountScopes.scope });
            const [removed] = yield* tx
              .delete(accounts)
              .where(eq(accounts.id, accountId))
              .returning();
            return Option.map(Option.fromUndefinedOr(removed), (row) =>
              toAccount(row, scopes.map((each) => each.scope).sort()),
            );
          }),
        )
        .pipe(Effect.mapError(accessError("The account could not be removed.")));
    }),
  } satisfies UserAccessAccounts["Service"];
};
