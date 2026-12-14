import { Job, Manager } from "@h4hkit/service-ifx";
import { type DateTime, type Effect, Schema } from "effect";

export class SyncRequest extends Schema.Class<SyncRequest>("SyncRequest")({
  accountId: Schema.Int,
  dueAt: Schema.DateTimeUtc, // when it was due, or requested
}) {}

export class SyncOutcome extends Schema.Class<SyncOutcome>("SyncOutcome")({
  status: Schema.Literals(["synced", "credentials-revoked", "account-removed"]),
  landed: Schema.Int,
  upserted: Schema.Int,
  removed: Schema.Int,
  skipped: Schema.Int,
}) {}

export class SyncFailed extends Schema.TaggedError<SyncFailed>()("SyncFailed", {
  accountId: Schema.Int,
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class SweepOutcome extends Schema.Class<SweepOutcome>("SweepOutcome")({
  started: Schema.Int,
}) {}

export class IntegrationFailed extends Schema.TaggedError<IntegrationFailed>()(
  "IntegrationFailed",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}

/** Queued by AccountManager on unlink; the worker's handler calls removeAccount. Queued with id `<accountId>`. */
export const RemoveAccountJob = Job.make("remove-account", {
  payload: { accountId: Schema.Int },
});

/**
 * Queued by AccountManager when a manager removes a member and chooses to remove their events; the
 * worker's handler calls removeMember. Queued with id `<memberId>`.
 */
export const RemoveMemberJob = Job.make("remove-member", {
  payload: { memberId: Schema.Int },
});

/**
 * Queued by CalendarManager for Sync now and after calendars are first chosen; the worker's
 * handler calls sync with dueAt = requestedAt. Queued with id `<accountId>/<requestedAt>`.
 */
export const SyncAccountJob = Job.make("sync-account", {
  payload: { accountId: Schema.Int, requestedAt: Schema.DateTimeUtcFromString },
});

/**
 * Syncing, in the worker only. `sync` is a durable workflow, one execution per account and due
 * time: it ingests the provider's raw changes into landing tables, then digests them into the
 * shared calendar. `sweep` starts the syncs that are due.
 */
export class IntegrationManagerSync extends Manager.Contract<
  IntegrationManagerSync,
  {
    sweep(tick: DateTime.Utc): Effect.Effect<SweepOutcome, IntegrationFailed>;
    sync(request: SyncRequest): Effect.Effect<SyncOutcome, SyncFailed>;
  }
>()("@h4hkit/skippy-integration-manager-contract/integration-manager/sync") {}

/**
 * Removing what syncing brought in, in the worker only: `removeAccount` removes a disconnected
 * account's data, then the account; `removeMember` does that for each of a removed member's
 * accounts, then removes the member's tags.
 */
export class IntegrationManagerCleanup extends Manager.Contract<
  IntegrationManagerCleanup,
  {
    removeAccount(accountId: number): Effect.Effect<void, IntegrationFailed>;
    removeMember(memberId: number): Effect.Effect<void, IntegrationFailed>;
  }
>()("@h4hkit/skippy-integration-manager-contract/integration-manager/cleanup") {}
