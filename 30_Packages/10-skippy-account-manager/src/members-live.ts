import {
  AccountManagerMembers,
  type MemberEdit,
  type NewMember,
  type RemovedEvents,
} from "@h4hkit/skippy-account-manager-contract";
import { RemoveMemberJob } from "@h4hkit/skippy-integration-manager-contract";
import { Manager } from "@h4hkit/service-ifx";
import {
  MemberChanges,
  MemberDraft,
  type MemberRecord,
  UserAccessMembers,
} from "@h4hkit/skippy-user-access-contract";
import { Effect, Option } from "effect";
import { emailTaken, inviteFailed, nextColor, rejected, toMember } from "./shared";

const notFound = () => rejected("not-found", "That member isn't in the household.");

/** The household's members: anyone may list them; only an active manager changes them. */
export const AccountManagerMembersLive = Manager.layer(
  AccountManagerMembers,
  Effect.gen(function* () {
    const userMembers = yield* UserAccessMembers;
    const memberRemovals = yield* RemoveMemberJob.Client;

    /** The household, once the actor is known to be an active manager. */
    const asManager = (actorId: number) =>
      Effect.gen(function* () {
        const members = yield* userMembers.list().pipe(Effect.orDie);
        const actor = members.find((m) => m.id === actorId);
        if (actor?.status !== "active" || actor.role !== "manager") {
          return yield* rejected("forbidden", "Only a household manager can do that.");
        }
        return members;
      });

    /** The member, if it is active. */
    const activeMember = (members: ReadonlyArray<MemberRecord>, memberId: number) => {
      const found = members.find((m) => m.id === memberId && m.status === "active");
      return found ? Effect.succeed(found) : Effect.fail(notFound());
    };

    /** Whether `memberId` is the only active manager. */
    const lastManager = (members: ReadonlyArray<MemberRecord>, memberId: number) => {
      const managers = members.filter((m) => m.status === "active" && m.role === "manager");
      return managers.length === 1 && managers[0]?.id === memberId;
    };

    const sendInvite = (actorId: number, memberId: number, email: string) =>
      userMembers.invite(actorId, memberId, email).pipe(
        Effect.catchTags({
          EmailTaken: (error) => Effect.fail(emailTaken(error)),
          DirectoryRejected: (error) => Effect.fail(inviteFailed(error)),
          UserAccessError: (error) => Effect.die(error),
        }),
        Effect.flatMap(
          Option.match({ onNone: () => Effect.fail(notFound()), onSome: Effect.succeed }),
        ),
      );

    const list = Effect.fn("AccountManagerMembers.list")(function* () {
      const members = yield* userMembers.list().pipe(Effect.orDie);
      return members.map((each) => toMember(each));
    });

    const add = Effect.fn("AccountManagerMembers.add")(function* (
      actorId: number,
      member: NewMember,
    ) {
      const members = yield* asManager(actorId);
      const email = member.email?.trim();
      const added = yield* userMembers
        .add(
          Option.some(actorId),
          new MemberDraft({
            displayName: member.displayName.trim(),
            color: member.color ?? nextColor(members),
            role: member.role,
            ...(email ? { email } : {}),
          }),
        )
        .pipe(
          Effect.catchTags({
            EmailTaken: (error) => Effect.fail(emailTaken(error)),
            UserAccessError: (error) => Effect.die(error),
          }),
        );
      // Kept even if Entra refuses: the manager can send the invitation again.
      return toMember(email ? yield* sendInvite(actorId, added.id, email) : added);
    });

    const update = Effect.fn("AccountManagerMembers.update")(function* (
      actorId: number,
      memberId: number,
      edit: MemberEdit,
    ) {
      const members = yield* asManager(actorId);
      const member = yield* activeMember(members, memberId);
      if (edit.role === "member" && member.role === "manager" && lastManager(members, member.id)) {
        return yield* rejected("last-manager", "The household needs at least one manager.");
      }
      const changes = new MemberChanges({
        ...(edit.displayName === undefined ? {} : { displayName: edit.displayName.trim() }),
        ...(edit.color === undefined ? {} : { color: edit.color }),
        ...(edit.role === undefined ? {} : { role: edit.role }),
      });
      const updated = yield* userMembers.update(actorId, member.id, changes).pipe(Effect.orDie);
      return yield* Option.match(updated, {
        onNone: () => Effect.fail(notFound()),
        onSome: (record) => Effect.succeed(toMember(record)),
      });
    });

    const invite = Effect.fn("AccountManagerMembers.invite")(function* (
      actorId: number,
      memberId: number,
      email: string,
    ) {
      const members = yield* asManager(actorId);
      const member = yield* activeMember(members, memberId);
      return toMember(yield* sendInvite(actorId, member.id, email.trim()));
    });

    const remove = Effect.fn("AccountManagerMembers.remove")(function* (
      actorId: number,
      memberId: number,
      events: RemovedEvents,
    ) {
      const members = yield* asManager(actorId);
      const member = yield* activeMember(members, memberId);
      if (member.id === actorId) {
        return yield* rejected("self-remove", "You can't remove yourself.");
      }
      if (member.role === "manager" && lastManager(members, member.id)) {
        return yield* rejected("last-manager", "The household needs at least one manager.");
      }
      const removed = yield* userMembers.remove(actorId, member.id, events).pipe(
        Effect.catchTags({
          // The member is removed already; only the guest is left in Entra, to delete by hand.
          DirectoryRejected: (error) =>
            Effect.logWarning("The guest could not be deleted from Entra.", error).pipe(
              Effect.as(Option.some(member)),
            ),
          UserAccessError: (error) => Effect.die(error),
        }),
      );
      if (events === "remove") {
        yield* memberRemovals
          .enqueue({ memberId: member.id }, { id: String(member.id) })
          .pipe(Effect.orDie);
      }
      return yield* Option.match(removed, {
        onNone: () => Effect.fail(notFound()),
        onSome: (record) => Effect.succeed(toMember(record, { removed: true })),
      });
    });

    return { list, add, update, invite, remove };
  }),
);
