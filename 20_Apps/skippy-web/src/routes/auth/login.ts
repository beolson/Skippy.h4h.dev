import { createFileRoute } from "@tanstack/react-router";
import { beginEntraSignIn, safeReturnTo } from "@/server/auth";

/** Starts signing in with Entra, then comes back to `returnTo`. */
export const Route = createFileRoute("/auth/login")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const returnTo = safeReturnTo(new URL(request.url).searchParams.get("returnTo"));
        const url = await beginEntraSignIn(request, returnTo);
        return Response.redirect(url.toString(), 302);
      },
    },
  },
});
