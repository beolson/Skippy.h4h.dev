import {
  AccountManagerSession,
  type Identity,
  SignInRejected,
} from "@h4hkit/skippy-account-manager-contract";
import { Manager } from "@h4hkit/service-ifx";
import { MemberDraft, UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { DateTime, Effect, Option } from "effect";
import { BootstrapEmails, nextColor, toMember } from "./shared";

/** Signing in: who Entra says signed in, as a member of the household. */
export const AccountManagerSessionLive = Manager.layer(
  AccountManagerSession,
  Effect.gen(function* () {
    const userMembers = yield* UserAccessMembers;
    const bootstrap = yield* BootstrapEmails;

    const signIn = Effect.fn("AccountManagerSession.signIn")(function* (identity: Identity) {
      const now = yield* DateTime.now;
      const bound = yield* userMembers.byObjectId(identity.objectId).pipe(Effect.orDie);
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
        yield* userMembers.recordSignIn(bound.value.id, now).pipe(Effect.orDie);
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
      const members = yield* userMembers.list().pipe(Effect.orDie);
      const added = yield* userMembers
        .add(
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
      yield* userMembers.recordSignIn(added.id, now).pipe(Effect.orDie);
      return toMember(added, { signedIn: true });
    });

    return { signIn };
  }),
);
