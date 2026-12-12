import { ResourceAccess } from "@h4hkit/service-ifx";
import { type DateTime, type Effect, type Option, Schema } from "effect";

/** A member of the household. */
export class MemberRecord extends Schema.Class<MemberRecord>("MemberRecord")({
  id: Schema.Int,
  displayName: Schema.String,
}) {}

/** A member's linked Google or Apple account, with the scopes its grant covers. */
export class AccountRecord extends Schema.Class<AccountRecord>("AccountRecord")({
  id: Schema.Int,
  memberId: Schema.Int,
  provider: Schema.Literals(["google", "apple"]),
  label: Schema.String, // Google email or Apple ID
  status: Schema.Literals(["connected", "failed", "removing"]),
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
 * Users: the household's members, and each member's connected accounts with their encrypted
 * credentials, granted scopes and status. It also makes the connections, since it is the only
 * service that holds credentials.
 */
export class UserAccess extends ResourceAccess.Contract<
  UserAccess,
  {
    migrate(): Effect.Effect<void, UserAccessError>;
    authorize(request: AuthorizeRequest): Effect.Effect<AuthorizationRecord, UserAccessError>;
    connect(
      memberId: number,
      proof: ProofRecord,
    ): Effect.Effect<AccountRecord, UserAccessError | CredentialsRejected>;
    member(memberId: number): Effect.Effect<Option.Option<MemberRecord>, UserAccessError>;
    accounts(memberId: number): Effect.Effect<ReadonlyArray<AccountRecord>, UserAccessError>;
    account(accountId: number): Effect.Effect<Option.Option<AccountRecord>, UserAccessError>;
    open(accountId: number): Effect.Effect<Option.Option<OpenAccount>, UserAccessError>;
    disconnect(accountId: number): Effect.Effect<Option.Option<AccountRecord>, UserAccessError>;
    recordFailure(
      accountId: number,
      reason: string,
      at: DateTime.Utc,
    ): Effect.Effect<void, UserAccessError>;
    removeAccount(accountId: number): Effect.Effect<Option.Option<AccountRecord>, UserAccessError>;
    addMember(
      actorId: Option.Option<number>,
      displayName: string,
    ): Effect.Effect<MemberRecord, UserAccessError>;
    members(): Effect.Effect<ReadonlyArray<MemberRecord>, UserAccessError>;
  }
>()("@h4hkit/skippy-user-access-contract/user-access") {}
