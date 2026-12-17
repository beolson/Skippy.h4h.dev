import type { Member } from "@h4hkit/skippy-account-manager-contract";
import { AccountManagerMembers } from "@h4hkit/skippy-account-manager-contract";
import { createMiddleware, createServerOnlyFn } from "@tanstack/react-start";
import { Effect } from "effect";
import { readSession } from "./auth";
import { run } from "./runtime";

/** Who is using the app: the signed-in member, if any, and the household's members. */
export interface Viewer {
  readonly member: Member | undefined;
  readonly members: ReadonlyArray<Member>; // removed ones too, for their old tags
}

/** The server functions anyone may call, signed in or not. Every other one needs a member. */
const publicFunctions = new Set(["getSession", "getSignInOptions"]);

/** A server function was called without a signed-in member. The page sends them to sign in. */
export class SignInRequired extends Error {
  constructor() {
    super("Sign in to continue.");
    this.name = "SignInRequired";
  }
}

/**
 * The session's member, if the session is valid and its member is still active: a removed member
 * is out on their next request, whatever their cookie says. Server only: start.ts, which imports
 * this module, is in the browser bundle too.
 */
export const resolveViewer = createServerOnlyFn((): Promise<Viewer> =>
  run(
    Effect.gen(function* () {
      const session = yield* Effect.promise(readSession);
      if (!session) return { member: undefined, members: [] };
      const members = yield* AccountManagerMembers.use((m) => m.list());
      const member = members.find(
        (each) => each.id === session.memberId && each.status === "active",
      );
      return { member, members: member ? members : [] };
    }),
  ),
);

/**
 * Every server function goes through this (see start.ts): it finds the viewer, and refuses any
 * function not in `publicFunctions` unless a member is signed in. A route guard alone wouldn't
 * protect server functions, which can be called directly.
 */
export const requireSignIn = createMiddleware({ type: "function" }).server(
  async ({ next, serverFnMeta }) => {
    const viewer = await resolveViewer();
    const open =
      publicFunctions.has(serverFnMeta.name) &&
      serverFnMeta.filename.endsWith("server/functions.ts");
    if (!viewer.member && !open) throw new SignInRequired();
    return next({ context: { viewer } });
  },
);

/** The signed-in member: requireSignIn has made sure there is one. */
export const signedIn = (context: { readonly viewer: Viewer }): Member => {
  if (!context.viewer.member) throw new SignInRequired();
  return context.viewer.member;
};
