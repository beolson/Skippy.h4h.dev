import { Manager } from "@h4hkit/service-ifx";
import { type Effect, Schema } from "effect";

/** What the app may do with a connection. Provider scopes stay inside UserAccess, which maps features to them. */
export const Feature = Schema.Literals(["calendar.read"]); // calendar.write, when the app writes back
export type Feature = typeof Feature.Type;

/** The providers an account can be linked to. */
export const Provider = Schema.Literals(["google", "apple"]);
export type Provider = typeof Provider.Type;

/** How the member goes on to link an account: Google's consent page, or Apple's instructions. */
export const LinkStart = Schema.Union([
  Schema.TaggedStruct("redirect", { url: Schema.String }), // Google OAuth consent
  Schema.TaggedStruct("password", { instructionsUrl: Schema.String }), // Apple app-specific password
]);
export type LinkStart = typeof LinkStart.Type;

/** What the member brings back to complete a link. */
export const LinkProof = Schema.Union([
  Schema.TaggedStruct("oauth", { state: Schema.String, code: Schema.String }),
  Schema.TaggedStruct("password", {
    appleId: Schema.String,
    appPassword: Schema.Redacted(Schema.String),
  }),
]);
export type LinkProof = typeof LinkProof.Type;

/** A linked account, with what its grant covers and what it still misses. */
export class Account extends Schema.Class<Account>("Account")({
  id: Schema.Int,
  memberId: Schema.Int,
  provider: Provider,
  label: Schema.String, // Google email or Apple ID
  status: Schema.Literals(["connected", "failed", "removing", "disconnected"]),
  lastError: Schema.optional(Schema.String),
  features: Schema.Array(Feature), // what its grant covers
  missing: Schema.Array(Feature), // required, not yet granted: offer updateLink
}) {}

/** A member's user account: who they are and the calendars they have linked. */
export class UserAccount extends Schema.Class<UserAccount>("UserAccount")({
  memberId: Schema.Int,
  displayName: Schema.String,
  accounts: Schema.Array(Account),
}) {}

/** What manageAccount is asked to do. */
export const AccountCommand = Schema.Union([
  Schema.TaggedStruct("beginLink", { provider: Provider }),
  Schema.TaggedStruct("completeLink", { proof: LinkProof }), // also completes updateLink
  Schema.TaggedStruct("updateLink", { accountId: Schema.Int }), // approve missing features
  Schema.TaggedStruct("unlink", { accountId: Schema.Int }),
]);
export type AccountCommand = typeof AccountCommand.Type;

export const AccountResult = Schema.Union([
  Schema.TaggedStruct("linkStarted", { start: LinkStart }), // beginLink, updateLink
  Schema.TaggedStruct("upToDate", { account: Account }), // updateLink: nothing missing
  Schema.TaggedStruct("linked", { account: Account }), // completeLink
  Schema.TaggedStruct("unlinked", { accountId: Schema.Int }), // unlink: removal queued
]);
export type AccountResult = typeof AccountResult.Type;

/** The palette a member's color is chosen from. Names, not hex: the UI owns the look. */
export const MemberColor = Schema.Literals([
  "tomato",
  "orange",
  "amber",
  "lime",
  "green",
  "teal",
  "sky",
  "blue",
  "indigo",
  "violet",
  "pink",
  "slate",
]);
export type MemberColor = typeof MemberColor.Type;

/** A manager invites, changes and removes members. */
export const MemberRole = Schema.Literals(["manager", "member"]);
export type MemberRole = typeof MemberRole.Type;

/** A member of the household, as the household page, the calendar and the session show them. */
export class Member extends Schema.Class<Member>("Member")({
  id: Schema.Int,
  displayName: Schema.String,
  color: MemberColor,
  role: MemberRole,
  email: Schema.optional(Schema.String),
  signIn: Schema.Literals(["none", "invited", "active"]), // none: no email, can't sign in
  status: Schema.Literals(["active", "removed"]),
}) {}

/** Who Entra says signed in, from the validated ID token. */
export class Identity extends Schema.Class<Identity>("Identity")({
  objectId: Schema.String, // oid
  email: Schema.optional(Schema.String), // email, or preferred_username
  name: Schema.optional(Schema.String),
}) {}

/** The person isn't a member of the household. `message` is safe to show. */
export class SignInRejected extends Schema.TaggedError<SignInRejected>()("SignInRejected", {
  reason: Schema.Literals(["not-invited", "removed"]),
  message: Schema.String,
}) {}

const DisplayName = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(60));
const Email = Schema.Trim.check(Schema.isPattern(/^[^@\s]+@[^@\s]+$/), Schema.isMaxLength(254));

/** What manageMembers is asked to do. Every command needs a manager. */
export const MemberCommand = Schema.Union([
  Schema.TaggedStruct("add", {
    displayName: DisplayName,
    color: Schema.optional(MemberColor), // the first unused color when left out
    email: Schema.optional(Email), // invites at once
    role: MemberRole,
  }),
  Schema.TaggedStruct("update", {
    memberId: Schema.Int,
    displayName: Schema.optional(DisplayName),
    color: Schema.optional(MemberColor),
    role: Schema.optional(MemberRole),
  }),
  Schema.TaggedStruct("invite", { memberId: Schema.Int, email: Email }), // also resends
  Schema.TaggedStruct("remove", {
    memberId: Schema.Int,
    events: Schema.Literals(["keep", "remove"]),
  }),
]);
export type MemberCommand = typeof MemberCommand.Type;

/** The account isn't there, or isn't the member's. */
export class AccountNotFound extends Schema.TaggedError<AccountNotFound>()("AccountNotFound", {
  id: Schema.Int,
}) {}

/** The provider turned the link down. `message` is safe to show. */
export class LinkRejected extends Schema.TaggedError<LinkRejected>()("LinkRejected", {
  reason: Schema.Literals([
    "bad-credentials",
    "consent-denied",
    "expired-state",
    "provider-unavailable",
  ]),
  message: Schema.String,
}) {}

/** The command was refused. `message` is safe to show. */
export class MemberRejected extends Schema.TaggedError<MemberRejected>()("MemberRejected", {
  reason: Schema.Literals([
    "invalid",
    "forbidden",
    "not-found",
    "email-taken",
    "last-manager",
    "self-remove",
    "invite-failed",
  ]),
  message: Schema.String,
}) {}

/**
 * A member's user account, called only from the web app: signing in, the household's members
 * (managed by its managers), and the connections each member makes to Google (OAuth) and Apple
 * (Apple ID with an app-specific password). It never touches calendars: choosing and syncing them
 * are CalendarManager's and IntegrationManager's.
 */
export class AccountManager extends Manager.Contract<
  AccountManager,
  {
    manageAccount(
      memberId: number,
      command: AccountCommand,
    ): Effect.Effect<AccountResult, AccountNotFound | LinkRejected>;
    queryAccount(memberId: number): Effect.Effect<UserAccount, AccountNotFound>;
    signIn(identity: Identity): Effect.Effect<Member, SignInRejected>;
    manageMembers(actorId: number, command: MemberCommand): Effect.Effect<Member, MemberRejected>;
    queryMembers(): Effect.Effect<ReadonlyArray<Member>>;
  }
>()("@h4hkit/skippy-account-manager-contract/account-manager") {}
