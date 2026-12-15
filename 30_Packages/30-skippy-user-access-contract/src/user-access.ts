import { ResourceAccess } from "@h4hkit/service-ifx";
import { type DateTime, type Effect, type Option, Schema } from "effect";

const Role = Schema.Literals(["manager", "member"]);

/** A member of the household. */
export class MemberRecord extends Schema.Class<MemberRecord>("MemberRecord")({
  id: Schema.Int,
  displayName: Schema.String,
  color: Schema.String,
  role: Role,
  email: Schema.optional(Schema.String),
  objectId: Schema.optional(Schema.String), // the Entra user it is bound to
  status: Schema.Literals(["active", "removed"]),
  invitedAt: Schema.optional(Schema.DateTimeUtc),
  signedInAt: Schema.optional(Schema.DateTimeUtc),
}) {}

/** A new member. */
export class MemberDraft extends Schema.Class<MemberDraft>("MemberDraft")({
  displayName: Schema.String,
  color: Schema.String,
  role: Role,
  email: Schema.optional(Schema.String), // stored; inviteGuest sends the invitation
  objectId: Schema.optional(Schema.String), // binds directly: the bootstrap manager
}) {}

/** What updateMember changes; what is left out stays. */
export class MemberChanges extends Schema.Class<MemberChanges>("MemberChanges")({
  displayName: Schema.optional(Schema.String),
  color: Schema.optional(Schema.String),
  role: Schema.optional(Role),
}) {}

/** Another active member already has the email. */
export class EmailTaken extends Schema.TaggedError<EmailTaken>()("EmailTaken", {
  email: Schema.String,
}) {}

/** Entra refused or couldn't be reached. `message` is safe to show; `cause` is for logs. */
export class DirectoryRejected extends Schema.TaggedError<DirectoryRejected>()(
  "DirectoryRejected",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}

/** A member's linked Google or Apple account, with the scopes its grant covers. */
export class AccountRecord extends Schema.Class<AccountRecord>("AccountRecord")({
  id: Schema.Int,
  memberId: Schema.Int,
  provider: Schema.Literals(["google", "apple"]),
  label: Schema.String, // Google email or Apple ID
  status: Schema.Literals(["connected", "failed", "removing", "disconnected"]),
  lastError: Schema.optional(Schema.String),
  scopes: Schema.Array(Schema.String), // as the provider reported them
  features: Schema.Array(Schema.String), // what those scopes cover
}) {}

export class AuthorizeRequest extends Schema.Class<AuthorizeRequest>("AuthorizeRequest")({
  memberId: Schema.Int,
  provider: Schema.Literals(["google", "apple"]),
  features: Schema.Array(Schema.String), // asked for; UserAccess maps them to scopes
  loginHint: Schema.optional(Schema.String), // the account's login, when updating a link
}) {}

/** Where the member goes next to grant access. */
export const AuthorizationRecord = Schema.Union([
  Schema.TaggedStruct("redirect", { url: Schema.String }), // Google OAuth consent
  Schema.TaggedStruct("password", { instructionsUrl: Schema.String }), // Apple app-specific password
]);
export type AuthorizationRecord = typeof AuthorizationRecord.Type;

/** What the member brings back: Google's code and state, or an Apple ID and app-specific password. */
export const ProofRecord = Schema.Union([
  Schema.TaggedStruct("oauth", { state: Schema.String, code: Schema.String }),
  Schema.TaggedStruct("password", {
    appleId: Schema.String,
    appPassword: Schema.Redacted(Schema.String),
  }),
]);
export type ProofRecord = typeof ProofRecord.Type;

/** A connected account and its decrypted credential: only `open` hands one out. */
export class OpenAccount extends Schema.Class<OpenAccount>("OpenAccount")({
  account: AccountRecord,
  secret: Schema.Redacted(Schema.String), // refresh token or app-specific password
}) {}

/** The provider turned the credentials down, or couldn't be reached to check them. */
export class CredentialsRejected extends Schema.TaggedError<CredentialsRejected>()(
  "CredentialsRejected",
  {
    reason: Schema.Literals([
      "bad-credentials",
      "consent-denied",
      "expired-state",
      "provider-unavailable",
    ]),
    message: Schema.String,
  },
) {}

/** Users could not be read or written. `cause` is for logs and traces only. */
export class UserAccessError extends Schema.TaggedError<UserAccessError>()("UserAccessError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

/**
 * The household's members, as the app knows them, and their place in the Entra directory, where
 * members who sign in are B2B guests. It also migrates the module's tables.
 */
export class UserAccessMembers extends ResourceAccess.Contract<
  UserAccessMembers,
  {
    /** Migrates every table of the user module. */
    migrate(): Effect.Effect<void, UserAccessError>;
    list(): Effect.Effect<ReadonlyArray<MemberRecord>, UserAccessError>;
    get(memberId: number): Effect.Effect<Option.Option<MemberRecord>, UserAccessError>;
    byObjectId(objectId: string): Effect.Effect<Option.Option<MemberRecord>, UserAccessError>;
    add(
      actorId: Option.Option<number>,
      draft: MemberDraft,
    ): Effect.Effect<MemberRecord, UserAccessError | EmailTaken>;
    update(
      actorId: number,
      memberId: number,
      changes: MemberChanges,
    ): Effect.Effect<Option.Option<MemberRecord>, UserAccessError>;
    /** Invites the member to Entra as a guest, so they can sign in. */
    invite(
      actorId: number,
      memberId: number,
      email: string,
    ): Effect.Effect<Option.Option<MemberRecord>, UserAccessError | DirectoryRejected | EmailTaken>;
    recordSignIn(memberId: number, at: DateTime.Utc): Effect.Effect<void, UserAccessError>;
    /**
     * Removes the member: they can't sign in, and none of their accounts keeps its credential. An
     * invited guest leaves Entra.
     */
    remove(
      actorId: number,
      memberId: number,
      events: "keep" | "remove",
    ): Effect.Effect<Option.Option<MemberRecord>, UserAccessError | DirectoryRejected>;
  }
>()("@h4hkit/skippy-user-access-contract/user-access/members") {}

/** Members' connected accounts, without their credentials: what is connected, and how it is. */
export class UserAccessAccounts extends ResourceAccess.Contract<
  UserAccessAccounts,
  {
    list(memberId: number): Effect.Effect<ReadonlyArray<AccountRecord>, UserAccessError>;
    get(accountId: number): Effect.Effect<Option.Option<AccountRecord>, UserAccessError>;
    recordFailure(
      accountId: number,
      reason: string,
      at: DateTime.Utc,
    ): Effect.Effect<void, UserAccessError>;
    /** Deletes the account, once everything it brought in is gone. */
    remove(accountId: number): Effect.Effect<Option.Option<AccountRecord>, UserAccessError>;
  }
>()("@h4hkit/skippy-user-access-contract/user-access/accounts") {}

/**
 * Accounts' credentials, the only service that holds them: it makes the connections (Google
 * OAuth, the iCloud login check), encrypts what they grant, opens it for a sync, and revokes it.
 */
export class UserAccessCredentials extends ResourceAccess.Contract<
  UserAccessCredentials,
  {
    authorize(request: AuthorizeRequest): Effect.Effect<AuthorizationRecord, UserAccessError>;
    connect(
      memberId: number,
      proof: ProofRecord,
    ): Effect.Effect<AccountRecord, UserAccessError | CredentialsRejected>;
    /** A connected account with its credential, decrypted. */
    open(accountId: number): Effect.Effect<Option.Option<OpenAccount>, UserAccessError>;
    /** Revokes the credential at the provider where it can, wipes it, and marks the account for removal. */
    disconnect(accountId: number): Effect.Effect<Option.Option<AccountRecord>, UserAccessError>;
  }
>()("@h4hkit/skippy-user-access-contract/user-access/credentials") {}
