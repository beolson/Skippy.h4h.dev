import {
  AccountManagerMembers,
  type MemberEdit,
  type NewMember,
  type RemovedEvents,
} from "@h4hkit/skippy-account-manager-contract";
import { CalendarAccessSchedule } from "@h4hkit/skippy-calendar-access-contract";
import { Manager } from "@h4hkit/service-ifx";
import { TodoAccessTodos } from "@h4hkit/skippy-todo-access-contract";
import {
  MemberChanges,
  MemberDraft,
  type MemberRecord,
  UserAccessAccounts,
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
    const userAccounts = yield* UserAccessAccounts;
    const schedule = yield* CalendarAccessSchedule;
    const todos = yield* TodoAccessTodos;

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

    /** What a member brought in: each account's calendar data, the account, then the member's tags. */
    const removeEvents = (memberId: number) =>
      Effect.gen(function* () {
        for (const account of yield* userAccounts.list(memberId)) {
          yield* schedule.removeAccount(account.id);
          yield* userAccounts.remove(account.id);
        }
        yield* schedule.removeMember(memberId);
      }).pipe(Effect.orDie);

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
      // The member goes last: one already removed can't be removed again, so if this fails part way
      // a manager can still finish it.
      if (events === "remove") yield* removeEvents(member.id);
      // Their assigned and claimed todos go up for grabs; their own go (todos FR-45, 46).
      yield* todos.removeMember(actorId, member.id).pipe(Effect.orDie);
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
      return yield* Option.match(removed, {
        onNone: () => Effect.fail(notFound()),
        onSome: (record) => Effect.succeed(toMember(record, { removed: true })),
      });
    });

    return { list, add, update, invite, remove };
  }),
);
