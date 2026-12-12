import {
  Account,
  type AccountCommand,
  AccountManager,
  AccountNotFound,
  type AccountResult,
  Feature,
  LinkRejected,
  Member,
  type MemberCommand,
  MemberRejected,
  UserAccount,
} from "@h4hkit/skippy-account-manager-contract";
import { RemoveAccountJob, SyncAccountJob } from "@h4hkit/skippy-integration-manager-contract";
import { Manager } from "@h4hkit/service-ifx";
import {
  type AccountRecord,
  AuthorizeRequest,
  type CredentialsRejected,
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
    const required = yield* RequiredFeatures;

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
    const toMember = (record: MemberRecord) =>
      new Member({ id: record.id, displayName: record.displayName });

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

    const manageMembers = Effect.fn("AccountManager.manageMembers")(function* (
      actorId: Option.Option<number>,
      command: MemberCommand,
    ) {
      switch (command._tag) {
        case "add": {
          const name = command.displayName.trim();
          if (name === "" || name.length > 60) {
            return yield* new MemberRejected({
              reason: "invalid",
              message: "A name needs 1 to 60 characters.",
            });
          }
          return toMember(yield* users.addMember(actorId, name).pipe(Effect.orDie));
        }
      }
    });

    const queryMembers = Effect.fn("AccountManager.queryMembers")(function* () {
      const members = yield* users.members().pipe(Effect.orDie);
      return members.map(toMember);
    });

    return { manageAccount, queryAccount, manageMembers, queryMembers };
  }),
);
