import { createFileRoute, redirect } from "@tanstack/react-router";
import { linkGoogle } from "@/server/functions";

type Search = { code?: string; state?: string; error?: string };

/**
 * Where Google sends the browser back after consent (`GOOGLE_REDIRECT_URI`). It completes the link,
 * then returns to the accounts page with what happened.
 */
export const Route = createFileRoute("/accounts/google/callback")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search.code === "string" ? { code: search.code } : {}),
    ...(typeof search.state === "string" ? { state: search.state } : {}),
    ...(typeof search.error === "string" ? { error: search.error } : {}),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const result = await linkGoogle({ data: deps });
    throw redirect({
      to: "/accounts",
      search: {
        notice: result.ok
          ? "Google Calendar linked. Choose which calendars to show."
          : result.message,
      },
      replace: true,
    });
  },
});
