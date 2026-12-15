import { AccountManagerSession } from "@h4hkit/skippy-account-manager-contract";
import { createFileRoute } from "@tanstack/react-router";
import { Effect } from "effect";
import { finishEntraSignIn, startSession } from "@/server/auth";
import { run } from "@/server/runtime";

const redirect = (to: string) => new Response(null, { status: 302, headers: { Location: to } });

/**
 * Where Entra sends the browser back (`ENTRA_REDIRECT_URI`). The ID token is checked, the member
 * found (AccountManagerSession.signIn), and the session cookie set; a person who isn't a member goes back
 * to the sign-in page with the reason.
 */
export const Route = createFileRoute("/auth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (new URL(request.url).searchParams.has("error")) {
          return redirect("/sign-in?error=cancelled");
        }
        let signedIn: Awaited<ReturnType<typeof finishEntraSignIn>>;
        try {
          signedIn = await finishEntraSignIn(request);
        } catch (error) {
          await run(Effect.logWarning("A sign-in callback was refused", error));
          return redirect("/sign-in?error=failed");
        }
        const result = await run(
          AccountManagerSession.use((m) => m.signIn(signedIn.identity)).pipe(Effect.result),
        );
        if (result._tag === "Failure") return redirect(`/sign-in?error=${result.failure.reason}`);
        await startSession(request, {
          memberId: result.success.id,
          objectId: signedIn.identity.objectId,
        });
        return redirect(signedIn.returnTo);
      },
    },
  },
});
