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

/** What `links.update` does: send the member to approve what's missing, or nothing is missing. */
export const LinkUpdate = Schema.Union([
  Schema.TaggedStruct("linkStarted", { start: LinkStart }),
  Schema.TaggedStruct("upToDate", { account: Account }),
]);
export type LinkUpdate = typeof LinkUpdate.Type;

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
/** An email address, as members are invited with. */
export const EmailAddress = Schema.Trim.check(
  Schema.isPattern(/^[^@\s]+@[^@\s]+$/),
  Schema.isMaxLength(254),
);

/** A member to add. */
export const NewMember = Schema.Struct({
  displayName: DisplayName,
  color: Schema.optional(MemberColor), // the first unused color when left out
  email: Schema.optional(EmailAddress), // invites at once
  role: MemberRole,
});
export type NewMember = typeof NewMember.Type;

/** What to change about a member; what is left out stays as it is. */
export const MemberEdit = Schema.Struct({
  displayName: Schema.optional(DisplayName),
  color: Schema.optional(MemberColor),
  role: Schema.optional(MemberRole),
});
export type MemberEdit = typeof MemberEdit.Type;

/** What happens to a removed member's events: kept on the calendar, or removed with them. */
export const RemovedEvents = Schema.Literals(["keep", "remove"]);
export type RemovedEvents = typeof RemovedEvents.Type;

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
 * The household's members, called only from the web app. Everyone may list them; every change
 * needs an active manager (`actorId`), and is refused with `forbidden` otherwise.
 */
export class AccountManagerMembers extends Manager.Contract<
  AccountManagerMembers,
  {
    list(): Effect.Effect<ReadonlyArray<Member>>;
    /** Adds a member, and invites them when an email is given. */
    add(actorId: number, member: NewMember): Effect.Effect<Member, MemberRejected>;
    update(
      actorId: number,
      memberId: number,
      edit: MemberEdit,
    ): Effect.Effect<Member, MemberRejected>;
    /** Invites the member to sign in with the email; also sends the invitation again. */
    invite(actorId: number, memberId: number, email: string): Effect.Effect<Member, MemberRejected>;
    /**
     * Removes the member; their linked calendars stop syncing. Removing their events too deletes
     * them first and the member last, so if it fails part way, removing them again finishes it.
     */
    remove(
      actorId: number,
      memberId: number,
      events: RemovedEvents,
    ): Effect.Effect<Member, MemberRejected>;
  }
>()("@h4hkit/skippy-account-manager-contract/account-manager/members") {}

/**
 * The connections a member makes to Google (OAuth) and Apple (Apple ID with an app-specific
 * password), called only from the web app. Choosing and syncing their calendars is
 * CalendarManager's; unlinking an account removes what it brought in.
 */
export class AccountManagerLinks extends Manager.Contract<
  AccountManagerLinks,
  {
    /** The member and the accounts they have linked. */
    get(memberId: number): Effect.Effect<UserAccount, AccountNotFound>;
    /** Starts linking an account: where the member goes next. */
    begin(memberId: number, provider: Provider): Effect.Effect<LinkStart, LinkRejected>;
    /** Completes a link, or the approval `update` started, with what the member brings back. */
    complete(memberId: number, proof: LinkProof): Effect.Effect<Account, LinkRejected>;
    /** Asks the provider for the features the account misses, if any. */
    update(
      memberId: number,
      accountId: number,
    ): Effect.Effect<LinkUpdate, AccountNotFound | LinkRejected>;
    /**
     * Disconnects the account, then removes its calendars, its events and the account itself. If
     * that fails part way, it no longer syncs, and unlinking again finishes it.
     */
    unlink(memberId: number, accountId: number): Effect.Effect<void, AccountNotFound>;
  }
>()("@h4hkit/skippy-account-manager-contract/account-manager/links") {}

/** Signing in, called only from the web app's sign-in routes. */
export class AccountManagerSession extends Manager.Contract<
  AccountManagerSession,
  {
    /** Finds the member Entra says signed in; makes a bootstrap manager on first sign-in. */
    signIn(identity: Identity): Effect.Effect<Member, SignInRejected>;
  }
>()("@h4hkit/skippy-account-manager-contract/account-manager/session") {}
