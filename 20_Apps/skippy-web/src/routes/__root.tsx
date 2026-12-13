import { HeadContent, Scripts, createRootRoute, redirect } from "@tanstack/react-router";
import { hasMember } from "@/lib/session";
import { getSession, type SessionView } from "@/server/functions";

import appCss from "@h4hkit/skippy-ui/globals.css?url";

/** Pages anyone may see. Everything else needs a signed-in member. */
const publicPaths = new Set(["/sign-in"]);

export const Route = createRootRoute({
  /**
   * Who is signed in, for every page (as `context.session`, the JSON pages decode with
   * useSession). Without a member, any page but a public one goes to sign in first. The server
   * functions check again on their own: this only decides what to show.
   */
  beforeLoad: async ({ location }) => {
    // JSON, as the server function encoded it: the route context must be serializable.
    const session = (await getSession()) as typeof SessionView.Encoded;
    if (!hasMember(session) && !publicPaths.has(location.pathname)) {
      throw redirect({ to: "/sign-in", search: { returnTo: location.href } });
    }
    return { session };
  },
  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
      {
        title: "Skippy",
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
    ],
  }),
  notFoundComponent: () => (
    <main className="container mx-auto p-4 pt-16">
      <h1>404</h1>
      <p>The requested page could not be found.</p>
    </main>
  ),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
