import {
  Account,
  type AccountCommand,
  AccountManager,
  AccountNotFound,
  type AccountResult,
  Feature,
  type Identity,
  LinkRejected,
  Member,
  MemberColor,
  type MemberCommand,
  MemberRejected,
  MemberRole,
  SignInRejected,
  UserAccount,
} from "@h4hkit/skippy-account-manager-contract";
import {
  RemoveAccountJob,
  RemoveMemberJob,
  SyncAccountJob,
} from "@h4hkit/skippy-integration-manager-contract";
import { Manager } from "@h4hkit/service-ifx";
import {
  type AccountRecord,
  AuthorizeRequest,
  type CredentialsRejected,
  type DirectoryRejected,
  type EmailTaken,
  MemberChanges,
  MemberDraft,
  type MemberRecord,
  UserAccess,
} from "@h4hkit/skippy-user-access-contract";
import { Config, DateTime, Effect, Option, Schema } from "effect";

/**
 * The features the app needs from every connection, from configuration (`REQUIRED_FEATURES`,
 * comma-separated; `calendar.read` by default). When a release needs another, every account shows
 * it as missing, and the account page offers to approve it.
 */
const RequiredFeatures = Config.String("REQUIRED_FEATURES").pipe(
  Config.withDefault("calendar.read"),
  Config.map((value) =>
    value
      .split(",")
      .map((each) => each.trim())
      .filter((each) => each !== ""),
  ),
  Config.map((values) => Schema.decodeUnknownSync(Schema.Array(Feature))(values)),
);

/**
 * Who becomes a manager on first sign-in, without an invitation (`BOOTSTRAP_MANAGER_EMAILS`,
 * comma-separated, compared without case). How a household gets its first manager.
 */
const BootstrapEmails = Config.String("BOOTSTRAP_MANAGER_EMAILS").pipe(
  Config.withDefault(""),
  Config.map(
    (value) =>
      new Set(
        value
          .split(",")
          .map((each) => each.trim().toLowerCase())
          .filter((each) => each !== ""),
      ),
  ),
);

const isColor = Schema.is(MemberColor);
const isRole = Schema.is(MemberRole);

const rejected = (reason: MemberRejected["reason"], message: string) =>
  new MemberRejected({ reason, message });

const emailTaken = (error: EmailTaken) =>
  rejected("email-taken", `Another member already has ${error.email}.`);

const inviteFailed = (error: DirectoryRejected) => rejected("invite-failed", error.message);

const linkRejected = (error: CredentialsRejected) =>
  new LinkRejected({ reason: error.reason, message: error.message });

const isFeature = Schema.is(Feature);

/** The members, their accounts, and the connections they make. */
export const AccountManagerLive = Manager.layer(
  AccountManager,
  Effect.gen(function* () {
    const users = yield* UserAccess;
    const syncs = yield* SyncAccountJob.Client;
    const removals = yield* RemoveAccountJob.Client;
    const memberRemovals = yield* RemoveMemberJob.Client;
    const required = yield* RequiredFeatures;
    const bootstrap = yield* BootstrapEmails;

    const toAccount = (record: AccountRecord) => {
      const features = record.features.filter(isFeature);
      return new Account({
        id: record.id,
        memberId: record.memberId,
        provider: record.provider,
        label: record.label,
        status: record.status,
        ...(record.lastError === undefined ? {} : { lastError: record.lastError }),
        features,
        missing: required.filter((feature) => !features.includes(feature)),
      });
    };
    /** The contract's member; `now` says what just changed that the record doesn't show yet. */
    const toMember = (record: MemberRecord, now: { signedIn?: true; removed?: true } = {}) =>
      new Member({
        id: record.id,
        displayName: record.displayName,
        // Colors outside today's palette (an older release's) show as the last one.
        color: isColor(record.color) ? record.color : "slate",
        role: isRole(record.role) ? record.role : "member",
        ...(record.email === undefined ? {} : { email: record.email }),
        signIn:
          now.signedIn || record.signedInAt !== undefined
            ? "active"
            : record.objectId !== undefined
              ? "invited"
              : "none",
        status: now.removed ? "removed" : record.status,
      });

    /** The first palette color no active member has; the palette again once all are taken. */
    const nextColor = (members: ReadonlyArray<MemberRecord>): MemberColor => {
      const used = members.filter((m) => m.status === "active").map((m) => m.color);
      const free = MemberColor.literals.find((color) => !used.includes(color));
      return free ?? MemberColor.literals[used.length % MemberColor.literals.length] ?? "slate";
    };

    /** The account, if it is the member's. */
    const owned = (memberId: number, accountId: number) =>
      users.account(accountId).pipe(
        Effect.orDie,
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(new AccountNotFound({ id: accountId })),
            onSome: (account) =>
              account.memberId === memberId
                ? Effect.succeed(account)
                : Effect.fail(new AccountNotFound({ id: accountId })),
          }),
        ),
      );

    const authorize = (request: AuthorizeRequest) =>
      users.authorize(request).pipe(
        Effect.mapError(
          (error) => new LinkRejected({ reason: "provider-unavailable", message: error.message }),
        ),
        Effect.map((start): AccountResult => ({ _tag: "linkStarted", start })),
      );

    const manageAccount = Effect.fn("AccountManager.manageAccount")(function* (
      memberId: number,
      command: AccountCommand,
    ) {
      switch (command._tag) {
        case "beginLink":
          return yield* authorize(
            new AuthorizeRequest({ memberId, provider: command.provider, features: required }),
          );
        case "updateLink": {
          const account = toAccount(yield* owned(memberId, command.accountId));
          // Apple's app-specific password already covers everything CalDAV can do.
          if (account.missing.length === 0 || account.provider === "apple") {
            return { _tag: "upToDate", account } satisfies AccountResult;
          }
          return yield* authorize(
            new AuthorizeRequest({
              memberId,
              provider: account.provider,
              features: account.missing,
              loginHint: account.label,
            }),
          );
        }
        case "completeLink": {
          const record = yield* users.connect(memberId, command.proof).pipe(
            Effect.catchTag("CredentialsRejected", (error) => Effect.fail(linkRejected(error))),
            Effect.catchTag("UserAccessError", (error) => Effect.die(error)),
          );
          // A new or reconnected account catches up at once; with no calendars chosen yet, the
          // sync does nothing.
          const requestedAt = yield* DateTime.now;
          yield* syncs
            .enqueue(
              { accountId: record.id, requestedAt },
              { id: `${record.id}/${DateTime.formatIso(requestedAt)}` },
            )
            .pipe(Effect.orDie);
          return { _tag: "linked", account: toAccount(record) } satisfies AccountResult;
        }
        case "unlink": {
          yield* owned(memberId, command.accountId);
          // At once: the credential is wiped and syncing stops. The data goes in the job.
          yield* users.disconnect(command.accountId).pipe(Effect.orDie);
          yield* removals
            .enqueue({ accountId: command.accountId }, { id: String(command.accountId) })
            .pipe(Effect.orDie);
          return { _tag: "unlinked", accountId: command.accountId } satisfies AccountResult;
        }
      }
    });

    const queryAccount = Effect.fn("AccountManager.queryAccount")(function* (memberId: number) {
      const member = yield* users.member(memberId).pipe(Effect.orDie);
      if (Option.isNone(member)) return yield* new AccountNotFound({ id: memberId });
      const accounts = yield* users.accounts(memberId).pipe(Effect.orDie);
      return new UserAccount({
        memberId,
        displayName: member.value.displayName,
        accounts: accounts.map(toAccount),
      });
    });

    const signIn = Effect.fn("AccountManager.signIn")(function* (identity: Identity) {
      const now = yield* DateTime.now;
      const bound = yield* users.memberByObjectId(identity.objectId).pipe(Effect.orDie);
      const email = identity.email?.trim().toLowerCase();
      const isBootstrap = email !== undefined && bootstrap.has(email);
      // A removed bootstrap manager comes back as a new manager, below; anyone else removed stays out.
      if (Option.isSome(bound) && !(bound.value.status === "removed" && isBootstrap)) {
        if (bound.value.status === "removed") {
          return yield* new SignInRejected({
            reason: "removed",
            message: "You're no longer a member of this household.",
          });
        }
        yield* users.recordSignIn(bound.value.id, now).pipe(Effect.orDie);
        return toMember(bound.value, { signedIn: true });
      }
      if (!isBootstrap) {
        // Says what Entra sent, so a manager can tell which email to invite (or bootstrap).
        yield* Effect.logInfo("Sign-in refused: not invited").pipe(
          Effect.annotateLogs({ email: email ?? "(none)", objectId: identity.objectId }),
        );
        return yield* new SignInRejected({
          reason: "not-invited",
          message: "You haven't been invited to this household. Ask one of its managers.",
        });
      }
      // A bootstrap manager: a member made on the spot, bound to who Entra says signed in.
      const members = yield* users.members().pipe(Effect.orDie);
      const added = yield* users
        .addMember(
          Option.none(),
          new MemberDraft({
            displayName: identity.name?.trim() || email,
            color: nextColor(members),
            role: "manager",
            email,
            objectId: identity.objectId,
          }),
        )
        .pipe(
          // Another active member has the email: the manager must invite it instead.
          Effect.catchTag("EmailTaken", () =>
            Effect.fail(
              new SignInRejected({
                reason: "not-invited",
                message: "A member already has your email. Ask a manager to invite you.",
              }),
            ),
          ),
          Effect.catchTag("UserAccessError", (error) => Effect.die(error)),
        );
      yield* users.recordSignIn(added.id, now).pipe(Effect.orDie);
      return toMember(added, { signedIn: true });
    });

    /** The command's member, if it is active. */
    const activeMember = (members: ReadonlyArray<MemberRecord>, memberId: number) => {
      const found = members.find((m) => m.id === memberId && m.status === "active");
      return found
        ? Effect.succeed(found)
        : Effect.fail(rejected("not-found", "That member isn't in the household."));
    };

    /** Whether `memberId` is the only active manager. */
    const lastManager = (members: ReadonlyArray<MemberRecord>, memberId: number) => {
      const managers = members.filter((m) => m.status === "active" && m.role === "manager");
      return managers.length === 1 && managers[0]?.id === memberId;
    };

    const invite = (actorId: number, memberId: number, email: string) =>
      users.inviteGuest(actorId, memberId, email).pipe(
        Effect.catchTags({
          EmailTaken: (error) => Effect.fail(emailTaken(error)),
          DirectoryRejected: (error) => Effect.fail(inviteFailed(error)),
          UserAccessError: (error) => Effect.die(error),
        }),
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(rejected("not-found", "That member isn't in the household.")),
            onSome: Effect.succeed,
          }),
        ),
      );

    const manageMembers = Effect.fn("AccountManager.manageMembers")(function* (
      actorId: number,
      command: MemberCommand,
    ) {
      const members = yield* users.members().pipe(Effect.orDie);
      const actor = members.find((m) => m.id === actorId);
      if (actor?.status !== "active" || actor.role !== "manager") {
        return yield* rejected("forbidden", "Only a household manager can do that.");
      }
      switch (command._tag) {
        case "add": {
          const email = command.email?.trim();
          const added = yield* users
            .addMember(
              Option.some(actorId),
              new MemberDraft({
                displayName: command.displayName.trim(),
                color: command.color ?? nextColor(members),
                role: command.role,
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
          return toMember(email ? yield* invite(actorId, added.id, email) : added);
        }
        case "update": {
          const member = yield* activeMember(members, command.memberId);
          if (command.role === "member" && member.role === "manager") {
            if (lastManager(members, member.id)) {
              return yield* rejected("last-manager", "The household needs at least one manager.");
            }
          }
          const changes = new MemberChanges({
            ...(command.displayName === undefined
              ? {}
              : { displayName: command.displayName.trim() }),
            ...(command.color === undefined ? {} : { color: command.color }),
            ...(command.role === undefined ? {} : { role: command.role }),
          });
          const updated = yield* users.updateMember(actorId, member.id, changes).pipe(Effect.orDie);
          return yield* Option.match(updated, {
            onNone: () => Effect.fail(rejected("not-found", "That member isn't in the household.")),
            onSome: (record) => Effect.succeed(toMember(record)),
          });
        }
        case "invite": {
          const member = yield* activeMember(members, command.memberId);
          return toMember(yield* invite(actorId, member.id, command.email.trim()));
        }
        case "remove": {
          const member = yield* activeMember(members, command.memberId);
          if (member.id === actorId) {
            return yield* rejected("self-remove", "You can't remove yourself.");
          }
          if (member.role === "manager" && lastManager(members, member.id)) {
            return yield* rejected("last-manager", "The household needs at least one manager.");
          }
          const removed = yield* users.removeMember(actorId, member.id, command.events).pipe(
            Effect.catchTags({
              // The member is removed already; only the guest is left in Entra, to delete by hand.
              DirectoryRejected: (error) =>
                Effect.logWarning("The guest could not be deleted from Entra.", error).pipe(
                  Effect.as(Option.some(member)),
                ),
              UserAccessError: (error) => Effect.die(error),
            }),
          );
          if (command.events === "remove") {
            yield* memberRemovals
              .enqueue({ memberId: member.id }, { id: String(member.id) })
              .pipe(Effect.orDie);
          }
          return yield* Option.match(removed, {
            onNone: () => Effect.fail(rejected("not-found", "That member isn't in the household.")),
            onSome: (record) => Effect.succeed(toMember(record, { removed: true })),
          });
        }
      }
    });

    const queryMembers = Effect.fn("AccountManager.queryMembers")(function* () {
      const members = yield* users.members().pipe(Effect.orDie);
      return members.map((each) => toMember(each));
    });

    return { manageAccount, queryAccount, signIn, manageMembers, queryMembers };
  }),
);
