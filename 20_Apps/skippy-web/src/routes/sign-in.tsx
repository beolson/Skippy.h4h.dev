import { Button, buttonVariants } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { Label } from "@h4hkit/skippy-ui/components/label";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { hasMember } from "@/lib/session";
import { getSignInOptions } from "@/server/functions";

type Search = { returnTo?: string; error?: string; signedOut?: string };

const messages: Record<string, string> = {
  "not-invited":
    "You haven't been invited to this household. Ask one of its managers to invite your email.",
  removed: "You're no longer a member of this household.",
  cancelled: "Signing in was cancelled.",
  failed: "Signing in didn't work. Please try again.",
};

/** Signing in: with Entra (Google, or an email code, for invited guests), or in dev by email. */
export const Route = createFileRoute("/sign-in")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search.returnTo === "string" ? { returnTo: search.returnTo } : {}),
    ...(typeof search.error === "string" ? { error: search.error } : {}),
    ...(search.signedOut !== undefined ? { signedOut: "1" } : {}),
  }),
  beforeLoad: ({ context }) => {
    if (hasMember(context.session)) throw redirect({ to: "/" });
  },
  loader: () => getSignInOptions(),
  component: SignIn,
});

function SignIn() {
  const options = Route.useLoaderData();
  const search = Route.useSearch();
  const returnTo = search.returnTo ?? "/";
  return (
    <main className="mx-auto grid max-w-sm gap-6 p-6 pt-24">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Skippy</h1>
        <p className="text-sm text-muted-foreground">The household calendar.</p>
      </div>
      {search.error && (
        <p role="alert" className="text-sm text-destructive">
          {messages[search.error] ?? messages["failed"]}
        </p>
      )}
      {search.signedOut && !search.error && (
        <p className="text-sm text-muted-foreground">You've signed out.</p>
      )}
      {options.entra ? (
        // A plain link: Entra's page is another site, so this is a full navigation.
        <a
          className={buttonVariants({ size: "lg" })}
          href={`/auth/login?returnTo=${encodeURIComponent(returnTo)}`}
        >
          Sign in
        </a>
      ) : (
        !options.dev && (
          <p className="text-sm text-muted-foreground">
            Sign-in isn't set up yet. See 10_Docs/features/sign-in/README.md.
          </p>
        )
      )}
      {options.dev && (
        <form method="post" action="/auth/dev-login" className="grid gap-2 rounded-lg border p-4">
          <p className="text-sm font-medium">Dev sign-in</p>
          <p className="text-xs text-muted-foreground">
            Only in development: sign in as any invited (or bootstrap) email, without Entra.
          </p>
          <Label htmlFor="dev-email">Email</Label>
          <Input id="dev-email" name="email" type="email" required />
          <input type="hidden" name="returnTo" value={returnTo} />
          <Button type="submit" variant="outline">
            Sign in as this email
          </Button>
        </form>
      )}
    </main>
  );
}
