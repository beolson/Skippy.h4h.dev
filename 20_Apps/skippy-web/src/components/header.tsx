import { Button } from "@h4hkit/skippy-ui/components/button";
import type { Member } from "@h4hkit/skippy-account-manager-contract";
import { Link } from "@tanstack/react-router";
import { MemberSwatch } from "./member-swatch";

/** The app's bar: where to go, and who is signed in. */
export function Header({ member }: { member: Member }) {
  return (
    <header className="flex flex-wrap items-center gap-4 border-b px-4 py-3">
      <Link to="/" className="text-lg font-semibold">
        Skippy
      </Link>
      <nav className="flex flex-wrap gap-3 text-sm">
        <Link to="/" className="[&.active]:font-semibold">
          Calendar
        </Link>
        <Link to="/todos" className="[&.active]:font-semibold">
          Todos
        </Link>
        <Link to="/groceries" className="[&.active]:font-semibold">
          Groceries
        </Link>
        <Link to="/plan" className="[&.active]:font-semibold">
          Meals
        </Link>
        <Link to="/recipes" className="[&.active]:font-semibold">
          Recipes
        </Link>
        <Link to="/household" className="[&.active]:font-semibold">
          Household
        </Link>
        <Link to="/accounts" className="[&.active]:font-semibold">
          Accounts
        </Link>
      </nav>
      <div className="ml-auto flex items-center gap-2 text-sm">
        <MemberSwatch member={member} />
        <span data-testid="current-member">{member.displayName}</span>
        {/* A form post: signing out is a full navigation, out to Entra and back. */}
        <form method="post" action="/auth/logout">
          <Button type="submit" variant="ghost" size="sm">
            Sign out
          </Button>
        </form>
      </div>
    </header>
  );
}
