import {
  DirectoryRejected,
  EmailTaken,
  type MemberChanges,
  type MemberDraft,
  UserAccessError,
  UserAccessMembers,
} from "@h4hkit/skippy-user-access-contract";
import { and, asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { DateTime, Effect, Option } from "effect";
import type { Directory } from "./graph-directory";
import { withMigrationsFolder } from "./migrations";
import { accounts, members } from "./schema";
import { accessError, isUniqueViolation, toMember } from "./shared";
import type { UserStore } from "./store";

/** `UserAccessMembers` over the module's store and the Entra directory. */
export const makeMembers = (store: UserStore, directory: Directory) => {
  const { db } = store;

  /**
   * Invites `email` to Entra for the member, and binds the member to the guest. Each step is safe to
   * repeat: Entra returns the existing user for an email it already knows.
   */
  const inviteGuest = (memberId: number, displayName: string, email: string, actorId: number) =>
    Effect.gen(function* () {
      const [current] = yield* db
        .select()
        .from(members)
        .where(eq(members.id, memberId))
        .pipe(Effect.mapError(accessError("The member could not be read.")));
      if (current === undefined) {
        return yield* Effect.fail(new UserAccessError({ message: `No member ${memberId}.` }));
      }
      // Once signed in, the member is who Entra says; a new email would be someone else.
      if (current.signedInAt !== null && current.email?.toLowerCase() !== email.toLowerCase()) {
        return yield* Effect.fail(
          new DirectoryRejected({
            message: "This member has signed in already; their email can't change.",
          }),
        );
      }
      const now = DateTime.toDateUtc(yield* DateTime.now);
      yield* db
        .update(members)
        .set({ email, updatedAt: now, updatedBy: actorId })
        .where(eq(members.id, memberId))
        .pipe(
          Effect.mapError((error) =>
            isUniqueViolation(error, "members_active_email")
              ? new EmailTaken({ email })
              : accessError("The member's email could not be stored.")(error),
          ),
        );
      const objectId = yield* directory.invite(email, displayName);
      yield* store.release(objectId);
      const [row] = yield* db
        .update(members)
        .set({ entraObjectId: objectId, invitedAt: now, updatedAt: now, updatedBy: actorId })
        .where(eq(members.id, memberId))
        .returning()
        .pipe(
          Effect.mapError((error) =>
            isUniqueViolation(error, "members_entra_object_id_key")
              ? new EmailTaken({ email })
              : accessError("The invitation could not be stored.")(error),
          ),
        );
      if (row === undefined) {
        return yield* Effect.fail(new UserAccessError({ message: `No member ${memberId}.` }));
      }
      return toMember(row);
    });

  return {
    migrate: Effect.fn("UserAccessMembers.migrate")(function* () {
      // The journal goes in this access's schema, apart from every other access's.
      yield* withMigrationsFolder((migrationsFolder) =>
        migrate(db, { migrationsFolder, migrationsSchema: "user" }),
      ).pipe(Effect.mapError(accessError("Users could not be migrated.")));
    }),

    list: Effect.fn("UserAccessMembers.list")(function* () {
      const rows = yield* db
        .select()
        .from(members)
        .orderBy(asc(members.displayName), asc(members.id))
        .pipe(Effect.mapError(accessError("The members could not be read.")));
      return rows.map(toMember);
    }),

    get: Effect.fn("UserAccessMembers.get")(function* (memberId: number) {
      const [row] = yield* db
        .select()
        .from(members)
        .where(eq(members.id, memberId))
        .pipe(Effect.mapError(accessError("The member could not be read.")));
      return Option.map(Option.fromUndefinedOr(row), toMember);
    }),

    byObjectId: Effect.fn("UserAccessMembers.byObjectId")(function* (objectId: string) {
      const [row] = yield* db
        .select()
        .from(members)
        .where(eq(members.entraObjectId, objectId))
        .pipe(Effect.mapError(accessError("The member could not be read.")));
      return Option.map(Option.fromUndefinedOr(row), toMember);
    }),

    add: Effect.fn("UserAccessMembers.add")(function* (
      actorId: Option.Option<number>,
      draft: MemberDraft,
    ) {
      const actor = Option.getOrNull(actorId);
      if (draft.objectId !== undefined) yield* store.release(draft.objectId);
      const [row] = yield* db
        .insert(members)
        .values({
          displayName: draft.displayName,
          color: draft.color,
          role: draft.role,
          email: draft.email ?? null,
          entraObjectId: draft.objectId ?? null,
          createdBy: actor,
          updatedBy: actor,
        })
        .returning()
        .pipe(
          // Bound to an Entra user already: two first sign-ins raced, and the other one won.
          Effect.map((rows) => ({ rows, bound: false })),
          Effect.catchIf(
            (error) =>
              draft.objectId !== undefined &&
              isUniqueViolation(error, "members_entra_object_id_key"),
            () => Effect.succeed({ rows: [], bound: true }),
          ),
          Effect.flatMap(({ rows, bound }) =>
            bound
              ? db
                  .select()
                  .from(members)
                  .where(eq(members.entraObjectId, draft.objectId ?? ""))
              : Effect.succeed(rows),
          ),
          Effect.mapError((error: unknown) =>
            isUniqueViolation(error, "members_active_email")
              ? new EmailTaken({ email: draft.email ?? "" })
              : accessError("The member could not be added.")(error),
          ),
        );
      if (row === undefined) {
        return yield* Effect.fail(new UserAccessError({ message: "The member was not added." }));
      }
      return toMember(row);
    }),

    update: Effect.fn("UserAccessMembers.update")(function* (
      actorId: number,
      memberId: number,
      changes: MemberChanges,
    ) {
      const now = DateTime.toDateUtc(yield* DateTime.now);
      const [row] = yield* db
        .update(members)
        .set({
          ...(changes.displayName === undefined ? {} : { displayName: changes.displayName }),
          ...(changes.color === undefined ? {} : { color: changes.color }),
          ...(changes.role === undefined ? {} : { role: changes.role }),
          updatedAt: now,
          updatedBy: actorId,
        })
        .where(and(eq(members.id, memberId), eq(members.status, "active")))
        .returning()
        .pipe(Effect.mapError(accessError("The member could not be changed.")));
      return Option.map(Option.fromUndefinedOr(row), toMember);
    }),

    invite: Effect.fn("UserAccessMembers.invite")(function* (
      actorId: number,
      memberId: number,
      email: string,
    ) {
      const [row] = yield* db
        .select()
        .from(members)
        .where(and(eq(members.id, memberId), eq(members.status, "active")))
        .pipe(Effect.mapError(accessError("The member could not be read.")));
      if (row === undefined) return Option.none();
      return Option.some(yield* inviteGuest(row.id, row.displayName, email, actorId));
    }),

    recordSignIn: Effect.fn("UserAccessMembers.recordSignIn")(function* (
      memberId: number,
      at: DateTime.Utc,
    ) {
      yield* db
        .update(members)
        .set({ signedInAt: DateTime.toDateUtc(at) })
        .where(eq(members.id, memberId))
        .pipe(Effect.mapError(accessError("The sign-in could not be recorded.")));
    }),

    remove: Effect.fn("UserAccessMembers.remove")(function* (
      actorId: number,
      memberId: number,
      events: "keep" | "remove",
    ) {
      const now = DateTime.toDateUtc(yield* DateTime.now);
      const removed = yield* db
        .transaction((tx) =>
          Effect.gen(function* () {
            const [before] = yield* tx.select().from(members).where(eq(members.id, memberId));
            if (before === undefined) return undefined;
            // Sign-in stops at once: the member is no longer active, and loses the email.
            const [row] = yield* tx
              .update(members)
              .set({ status: "removed", email: null, updatedAt: now, updatedBy: actorId })
              .where(eq(members.id, memberId))
              .returning();
            // Syncing stops at once too: no account keeps its credential.
            const owned = yield* tx
              .select({ id: accounts.id })
              .from(accounts)
              .where(eq(accounts.memberId, memberId));
            yield* store.wipeCredentials(
              tx,
              owned.map((each) => each.id),
              events === "remove" ? "removing" : "disconnected",
              now,
              actorId,
            );
            return { row, invited: before.invitedAt !== null };
          }),
        )
        .pipe(Effect.mapError(accessError("The member could not be removed.")));
      if (removed?.row === undefined) return Option.none();
      // Only a guest the app invited leaves Entra; the directory never deletes a tenant member.
      const objectId = removed.row.entraObjectId;
      if (removed.invited && objectId !== null) yield* directory.remove(objectId);
      return Option.some(toMember(removed.row));
    }),
  } satisfies UserAccessMembers["Service"];
};
