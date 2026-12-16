import {
  AccountManagerLinks,
  AccountNotFound,
  type LinkProof,
  LinkRejected,
  type LinkUpdate,
  type Provider,
  UserAccount,
} from "@h4hkit/skippy-account-manager-contract";
import { CalendarAccessSchedule } from "@h4hkit/skippy-calendar-access-contract";
import { SyncCalendarsJob } from "@h4hkit/skippy-calendar-manager-contract";
import { Manager } from "@h4hkit/service-ifx";
import {
  AuthorizeRequest,
  UserAccessAccounts,
  UserAccessCredentials,
  UserAccessMembers,
} from "@h4hkit/skippy-user-access-contract";
import { DateTime, Effect, Option } from "effect";
import { linkRejected, RequiredFeatures, toAccount } from "./shared";

/** The accounts a member links to Google and Apple, and the features each grant covers. */
export const AccountManagerLinksLive = Manager.layer(
  AccountManagerLinks,
  Effect.gen(function* () {
    const userAccounts = yield* UserAccessAccounts;
    const credentials = yield* UserAccessCredentials;
    const userMembers = yield* UserAccessMembers;
    const schedule = yield* CalendarAccessSchedule;
    const syncs = yield* SyncCalendarsJob.Client;
    const required = yield* RequiredFeatures;
    const account = toAccount(required);

    /** The account, if it is the member's. */
    const owned = (memberId: number, accountId: number) =>
      userAccounts.get(accountId).pipe(
        Effect.orDie,
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(new AccountNotFound({ id: accountId })),
            onSome: (record) =>
              record.memberId === memberId
                ? Effect.succeed(record)
                : Effect.fail(new AccountNotFound({ id: accountId })),
          }),
        ),
      );

    const authorize = (request: AuthorizeRequest) =>
      credentials
        .authorize(request)
        .pipe(
          Effect.mapError(
            (error) => new LinkRejected({ reason: "provider-unavailable", message: error.message }),
          ),
        );

    const get = Effect.fn("AccountManagerLinks.get")(function* (memberId: number) {
      const member = yield* userMembers.get(memberId).pipe(Effect.orDie);
      if (Option.isNone(member)) return yield* new AccountNotFound({ id: memberId });
      const accounts = yield* userAccounts.list(memberId).pipe(Effect.orDie);
      return new UserAccount({
        memberId,
        displayName: member.value.displayName,
        accounts: accounts.map(account),
      });
    });

    const begin = Effect.fn("AccountManagerLinks.begin")(function* (
      memberId: number,
      provider: Provider,
    ) {
      return yield* authorize(new AuthorizeRequest({ memberId, provider, features: required }));
    });

    const complete = Effect.fn("AccountManagerLinks.complete")(function* (
      memberId: number,
      proof: LinkProof,
    ) {
      const record = yield* credentials.connect(memberId, proof).pipe(
        Effect.catchTag("CredentialsRejected", (error) => Effect.fail(linkRejected(error))),
        Effect.catchTag("UserAccessError", (error) => Effect.die(error)),
      );
      // A new or reconnected account catches up at once; with no calendars chosen yet, it
      // has no schedule, so nothing is due.
      yield* schedule.requestSync(record.id).pipe(Effect.orDie);
      const requestedAt = yield* DateTime.now;
      yield* syncs
        .enqueue({}, { id: `${record.id}/${DateTime.formatIso(requestedAt)}` })
        .pipe(Effect.orDie);
      return account(record);
    });

    const update = Effect.fn("AccountManagerLinks.update")(function* (
      memberId: number,
      accountId: number,
    ) {
      const userAccounts = account(yield* owned(memberId, accountId));
      // Apple's app-specific password already covers everything CalDAV can do.
      if (userAccounts.missing.length === 0 || userAccounts.provider === "apple") {
        return { _tag: "upToDate", account: userAccounts } satisfies LinkUpdate;
      }
      const start = yield* authorize(
        new AuthorizeRequest({
          memberId,
          provider: userAccounts.provider,
          features: userAccounts.missing,
          loginHint: userAccounts.label,
        }),
      );
      return { _tag: "linkStarted", start } satisfies LinkUpdate;
    });

    const unlink = Effect.fn("AccountManagerLinks.unlink")(function* (
      memberId: number,
      accountId: number,
    ) {
      yield* owned(memberId, accountId);
      // The credential first, so syncing stops; the account last, since its calendar data refers to
      // it. Each step is safe to repeat: if one fails, unlinking again finishes the rest.
      yield* credentials.disconnect(accountId).pipe(Effect.orDie);
      yield* schedule.removeAccount(accountId).pipe(Effect.orDie);
      yield* userAccounts.remove(accountId).pipe(Effect.orDie);
    });

    return { get, begin, complete, update, unlink };
  }),
);
