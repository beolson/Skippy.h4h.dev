import { AccountManagerSession } from "@h4hkit/skippy-account-manager-contract";
import { createFileRoute } from "@tanstack/react-router";
import { Effect } from "effect";
import { devIdentity, devSignInEnabled, safeReturnTo, startSession } from "@/server/auth";
import { run } from "@/server/runtime";

const redirect = (to: string) => new Response(null, { status: 303, headers: { Location: to } });

/**
 * Signs in as an email without Entra, for `just dev` and UAT. It exists only in a dev build with
 * `AUTH_DEV_LOGIN=true`; anywhere else it is not found. The identity is the one the local
 * directory gives an invited email, and goes through the same AccountManagerSession.signIn.
 */
export const Route = createFileRoute("/auth/dev-login")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!devSignInEnabled) return new Response("Not found", { status: 404 });
        const form = await request.formData();
        const field = form.get("email");
        const email = typeof field === "string" ? field.trim() : "";
        const returnTo = safeReturnTo(form.get("returnTo"));
        if (!email.includes("@")) return redirect("/sign-in?error=failed");
        const identity = devIdentity(email);
        const result = await run(
          AccountManagerSession.use((m) => m.signIn(identity)).pipe(Effect.result),
        );
        if (result._tag === "Failure") return redirect(`/sign-in?error=${result.failure.reason}`);
        await startSession(request, { memberId: result.success.id, objectId: identity.objectId });
        return redirect(returnTo);
      },
    },
  },
});
