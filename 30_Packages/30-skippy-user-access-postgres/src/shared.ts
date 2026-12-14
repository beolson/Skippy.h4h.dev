/**
 * What the user module's services share: errors, the providers' ids, and mapping rows to records.
 * Private to the package.
 */
import { AccountRecord, MemberRecord, UserAccessError } from "@h4hkit/skippy-user-access-contract";
import { DateTime } from "effect";
import { featuresCovered, type Provider } from "./scopes";
import type { accounts, members } from "./schema";

/** The providers' ids in the seeded `providers` lookup. */
export const providerIds = { google: 2, apple: 3 } as const satisfies Record<Provider, number>;
export const providerOf = (id: number): Provider =>
  id === providerIds.google ? "google" : "apple";

// The driver's error stays in `cause`, for logs and traces; callers see only what failed.
export const accessError = (message: string) => (cause: unknown) =>
  new UserAccessError({ message, cause });

export type AccountRow = typeof accounts.$inferSelect;
export type MemberRow = typeof members.$inferSelect;

export const toMember = (row: MemberRow) =>
  new MemberRecord({
    id: row.id,
    displayName: row.displayName,
    color: row.color,
    role: row.role,
    status: row.status,
    ...(row.email === null ? {} : { email: row.email }),
    ...(row.entraObjectId === null ? {} : { objectId: row.entraObjectId }),
    ...(row.invitedAt === null ? {} : { invitedAt: DateTime.fromDateUnsafe(row.invitedAt) }),
    ...(row.signedInAt === null ? {} : { signedInAt: DateTime.fromDateUnsafe(row.signedInAt) }),
  });

/**
 * Postgres's unique_violation, on the given constraint or index. The driver's error wraps it: in
 * an Effect Cause (its `reasons`), a SqlError (`reason`) and plain `cause`s, down to pg's error.
 */
export const isUniqueViolation = (error: unknown, name: string): boolean => {
  const seen = new Set<unknown>();
  const visit = (each: unknown): boolean => {
    if (typeof each !== "object" || each === null || seen.has(each)) return false;
    seen.add(each);
    const fields = each as {
      code?: unknown;
      constraint?: unknown;
      cause?: unknown;
      reason?: unknown;
      reasons?: unknown;
      error?: unknown;
      defect?: unknown;
    };
    if (fields.code === "23505" && fields.constraint === name) return true;
    const reasons = Array.isArray(fields.reasons) ? fields.reasons : [];
    return [fields.cause, fields.reason, fields.error, fields.defect, ...reasons].some(visit);
  };
  return visit(error);
};

export const toAccount = (row: AccountRow, scopes: ReadonlyArray<string>) => {
  const provider = providerOf(row.providerId);
  return new AccountRecord({
    id: row.id,
    memberId: row.memberId,
    provider,
    label: row.label,
    status: row.status,
    ...(row.lastError === null ? {} : { lastError: row.lastError }),
    scopes,
    features: featuresCovered(provider, scopes),
  });
};
