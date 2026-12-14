import {
  CalendarAccessProvider,
  CalendarAccessSchedule,
  SyncCounts,
} from "@h4hkit/skippy-calendar-access-contract";
import {
  IntegrationFailed,
  IntegrationManagerCleanup,
  IntegrationManagerSync,
  SweepOutcome,
  SyncFailed,
  SyncOutcome,
  type SyncRequest,
} from "@h4hkit/skippy-integration-manager-contract";
import { Manager, Strategy } from "@h4hkit/service-ifx";
import { UserAccessAccounts, UserAccessCredentials } from "@h4hkit/skippy-user-access-contract";
import { DateTime, Effect, Option, Schema } from "effect";
import { Activity, Workflow } from "effect/workflow";

/** How many due syncs one sweep starts at most. The rest wait for the next minute. */
const sweepLimit = 100;

/** The sync's id, `<accountId>/<dueAt>`: also its landing batch's, so a retried ingest replaces it. */
const syncId = (payload: { readonly accountId: number; readonly dueAt: string }) =>
  `${payload.accountId}/${payload.dueAt}`;

/** One sync of one account: open, ingest, digest, record. Kept in Postgres by the workflow engine. */
const Sync = Workflow.make("sync", {
  payload: { accountId: Schema.Int, dueAt: Schema.String },
  success: SyncOutcome,
  error: SyncFailed,
  idempotencyKey: syncId,
});

/** What `open` hands to the next steps. Never the credential: workflow state is stored. */
const Opened = Schema.Union([
  Schema.TaggedStruct("open", {
    provider: Schema.Literals(["google", "apple"]),
    memberId: Schema.Int,
    login: Schema.String,
  }),
  Schema.TaggedStruct("closed", {}),
]);

const Ingested = Schema.Union([
  Schema.TaggedStruct("ingested", { batchId: Schema.Int, landed: Schema.Int }),
  Schema.TaggedStruct("revoked", {}),
]);

const Digested = Schema.Struct({ upserted: Schema.Int, removed: Schema.Int, skipped: Schema.Int });

const failed = (accountId: number, message: string) => (cause: unknown) =>
  new SyncFailed({ accountId, message, cause });

/** Why a sync failed, for the member: what didn't work, and the provider's or database's reason. */
const failureReason = (error: SyncFailed) => {
  const cause: unknown = error.cause;
  const detail =
    typeof cause === "object" && cause !== null && "message" in cause
      ? String(cause.message)
      : undefined;
  return detail && detail !== error.message ? `${error.message} ${detail}` : error.message;
};

const integrationFailed = (message: string) => (cause: unknown) =>
  new IntegrationFailed({ message, cause });

const emptyOutcome = (status: SyncOutcome["status"]) =>
  new SyncOutcome({ status, landed: 0, upserted: 0, removed: 0, skipped: 0 });

/**
 * Syncing, in the worker. `sync` is the durable workflow; `sweep` starts the ones that are due.
 * Ingest and digest reach a provider's format, so they choose the CalendarAccessProvider
 * implementation by the account's provider; the schedule is the same for every provider.
 */
export const IntegrationManagerSyncLive = Manager.workflow(IntegrationManagerSync, {
  workflow: Sync,
  body: (payload) =>
    Effect.gen(function* () {
      const { accountId } = payload;
      const providers = yield* Strategy.of(CalendarAccessProvider);
      const schedule = yield* CalendarAccessSchedule;
      const userAccounts = yield* UserAccessAccounts;
      const credentials = yield* UserAccessCredentials;

      // 1. Is the account still connected? A failed or removed one ends the sync here.
      const opened = yield* Activity.make({
        name: "open",
        success: Opened,
        error: SyncFailed,
        execute: credentials.open(accountId).pipe(
          Effect.map(
            Option.match({
              onNone: () => ({ _tag: "closed" as const }),
              onSome: ({ account }) => ({
                _tag: "open" as const,
                provider: account.provider,
                memberId: account.memberId,
                login: account.label,
              }),
            }),
          ),
          Effect.mapError(failed(accountId, "The account could not be opened.")),
        ),
      });
      if (opened._tag === "closed") return emptyOutcome("account-removed");
      const provider = providers.select(opened.provider);

      // 2–4. A failure from here on is recorded on the schedule, for the member to see, before the
      // sync fails. The next sweep tries again at the account's next due time.
      return yield* Effect.gen(function* () {
        // 2. Ingest: the provider's raw changes into a landing batch. A revoked credential marks
        // the account failed; the events from the last good sync stay.
        const ingested = yield* Activity.make({
          name: "ingest",
          success: Ingested,
          error: SyncFailed,
          execute: Effect.gen(function* () {
            const account = yield* credentials.open(accountId);
            if (Option.isNone(account)) return { _tag: "revoked" as const };
            const result = yield* CalendarAccessProvider.use((access) =>
              access.ingest({
                syncId: syncId(payload),
                accountId,
                memberId: opened.memberId,
                login: opened.login,
                secret: account.value.secret,
              }),
            ).pipe(Effect.provide(provider));
            return { _tag: "ingested" as const, batchId: result.batchId, landed: result.landed };
          }).pipe(
            Effect.catchTag("CredentialsRevoked", (error) =>
              Effect.gen(function* () {
                const at = yield* DateTime.now;
                yield* userAccounts.recordFailure(accountId, error.message, at);
                return { _tag: "revoked" as const };
              }),
            ),
            Effect.mapError(failed(accountId, "The account's changes could not be fetched.")),
          ),
        });
        if (ingested._tag === "revoked") return emptyOutcome("credentials-revoked");

        // 3. Digest: the batch into the shared calendar, by the sync rules.
        const digested = yield* Activity.make({
          name: "digest",
          success: Digested,
          error: SyncFailed,
          execute: CalendarAccessProvider.use((access) => access.digest(ingested.batchId)).pipe(
            Effect.provide(provider),
            Effect.map(({ upserted, removed, skipped }) => ({ upserted, removed, skipped })),
            Effect.mapError(failed(accountId, "The account's changes could not be applied.")),
          ),
        });

        // 4. Record when it last synced, and what it did.
        yield* Activity.make({
          name: "record",
          error: SyncFailed,
          execute: Effect.gen(function* () {
            const at = yield* DateTime.now;
            const counts = new SyncCounts({
              landed: ingested.landed,
              upserted: digested.upserted,
              removed: digested.removed,
            });
            yield* schedule.recordSync(accountId, at, counts);
          }).pipe(Effect.mapError(failed(accountId, "The sync could not be recorded."))),
        });

        return new SyncOutcome({ status: "synced", landed: ingested.landed, ...digested });
      }).pipe(
        Effect.tapError((error) =>
          Activity.make({
            name: "record-failure",
            execute: Effect.gen(function* () {
              const at = yield* DateTime.now;
              yield* schedule.recordSyncFailure(accountId, at, failureReason(error));
            }).pipe(
              // Recording is best effort: the sync's own failure is what the workflow reports.
              Effect.catch((cause) =>
                Effect.logWarning("The failed sync could not be recorded.", cause),
              ),
            ),
          }),
        ),
      );
    }),
  make: (handle) =>
    Effect.gen(function* () {
      const calendar = yield* CalendarAccessSchedule;

      return {
        sweep: Effect.fn("IntegrationManagerSync.sweep")(function* (tick: DateTime.Utc) {
          const due = yield* calendar
            .claimDue(tick, sweepLimit)
            .pipe(Effect.mapError(integrationFailed("The due syncs could not be claimed.")));
          // Started without waiting; a repeated start of the same sync runs once.
          yield* Effect.forEach(due, (each) =>
            handle.start({ accountId: each.accountId, dueAt: DateTime.formatIso(each.dueAt) }),
          );
          return new SweepOutcome({ started: due.length });
        }),
        sync: (request: SyncRequest) =>
          handle
            .execute({ accountId: request.accountId, dueAt: DateTime.formatIso(request.dueAt) })
            .pipe(Effect.withSpan("IntegrationManagerSync.sync")),
      };
    }),
});

/** Removes an unlinked account's data, or a removed member's. Every step is safe to repeat. */
export const IntegrationManagerCleanupLive = Manager.layer(
  IntegrationManagerCleanup,
  Effect.gen(function* () {
    const calendar = yield* CalendarAccessSchedule;
    const userAccounts = yield* UserAccessAccounts;

    /** The account's calendar rows refer to it, so they go first. */
    const removeOne = (accountId: number) =>
      Effect.gen(function* () {
        yield* calendar
          .removeAccount(accountId)
          .pipe(
            Effect.mapError(integrationFailed("The account's calendar data could not be removed.")),
          );
        yield* userAccounts
          .remove(accountId)
          .pipe(Effect.mapError(integrationFailed("The account could not be removed.")));
      });

    return {
      removeAccount: Effect.fn("IntegrationManagerCleanup.removeAccount")(function* (
        accountId: number,
      ) {
        yield* removeOne(accountId);
      }),
      removeMember: Effect.fn("IntegrationManagerCleanup.removeMember")(function* (
        memberId: number,
      ) {
        // Each account goes as an unlinked one does; then the member's tags.
        const owned = yield* userAccounts
          .list(memberId)
          .pipe(Effect.mapError(integrationFailed("The member's accounts could not be read.")));
        for (const account of owned) yield* removeOne(account.id);
        yield* calendar
          .removeMember(memberId)
          .pipe(Effect.mapError(integrationFailed("The member's tags could not be removed.")));
      }),
    };
  }),
);
