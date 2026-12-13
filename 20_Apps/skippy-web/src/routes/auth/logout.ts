import { createFileRoute } from "@tanstack/react-router";
import { endSession, entraSignOutUrl } from "@/server/auth";

/** Signs out here, then at Entra, which comes back to the sign-in page. */
export const Route = createFileRoute("/auth/logout")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        endSession();
        const back = `${new URL(request.url).origin}/sign-in?signedOut=1`;
        const location = (await entraSignOutUrl(back)) ?? "/sign-in?signedOut=1";
        return new Response(null, { status: 303, headers: { Location: location } });
      },
    },
  },
});
