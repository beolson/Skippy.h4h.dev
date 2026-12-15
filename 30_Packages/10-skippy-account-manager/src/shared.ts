/**
 * What the account-manager module's services share: configuration, and mapping UserAccess's
 * records to the contract's types. Private to the package.
 */
import {
  Account,
  Feature,
  LinkRejected,
  Member,
  MemberColor,
  MemberRejected,
  MemberRole,
} from "@h4hkit/skippy-account-manager-contract";
import type {
  AccountRecord,
  CredentialsRejected,
  DirectoryRejected,
  EmailTaken,
  MemberRecord,
} from "@h4hkit/skippy-user-access-contract";
import { Config, Schema } from "effect";

/**
 * The features the app needs from every connection, from configuration (`REQUIRED_FEATURES`,
 * comma-separated; `calendar.read` by default). When a release needs another, every account shows
 * it as missing, and the account page offers to approve it.
 */
export const RequiredFeatures = Config.String("REQUIRED_FEATURES").pipe(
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
export const BootstrapEmails = Config.String("BOOTSTRAP_MANAGER_EMAILS").pipe(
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

export const rejected = (reason: MemberRejected["reason"], message: string) =>
  new MemberRejected({ reason, message });

export const emailTaken = (error: EmailTaken) =>
  rejected("email-taken", `Another member already has ${error.email}.`);

export const inviteFailed = (error: DirectoryRejected) => rejected("invite-failed", error.message);

export const linkRejected = (error: CredentialsRejected) =>
  new LinkRejected({ reason: error.reason, message: error.message });

const isFeature = Schema.is(Feature);

/** The contract's account, with the features it misses of those `required`. */
export const toAccount = (required: ReadonlyArray<Feature>) => (record: AccountRecord) => {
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
export const toMember = (record: MemberRecord, now: { signedIn?: true; removed?: true } = {}) =>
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
export const nextColor = (members: ReadonlyArray<MemberRecord>): MemberColor => {
  const used = members.filter((m) => m.status === "active").map((m) => m.color);
  const free = MemberColor.literals.find((color) => !used.includes(color));
  return free ?? MemberColor.literals[used.length % MemberColor.literals.length] ?? "slate";
};
