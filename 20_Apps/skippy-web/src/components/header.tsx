import { Button } from "@h4hkit/skippy-ui/components/button";
import type { Member } from "@h4hkit/skippy-account-manager-contract";
import { Link, useRouter } from "@tanstack/react-router";
import { leave } from "@/server/functions";

/** The app's bar: where to go, and who is using it. */
export function Header({ member }: { member: Member }) {
  const router = useRouter();
  const switchMember = async () => {
    await leave();
    await router.navigate({ to: "/" });
    await router.invalidate();
  };
  return (
    <header className="flex flex-wrap items-center gap-4 border-b px-4 py-3">
      <Link to="/" className="text-lg font-semibold">
        Skippy
      </Link>
      <nav className="flex gap-3 text-sm">
        <Link to="/" className="[&.active]:font-semibold">
          Calendar
        </Link>
        <Link to="/accounts" className="[&.active]:font-semibold">
          Accounts
        </Link>
      </nav>
      <div className="ml-auto flex items-center gap-2 text-sm">
        <span data-testid="current-member">{member.displayName}</span>
        <Button variant="ghost" size="sm" onClick={switchMember}>
          Switch
        </Button>
      </div>
    </header>
  );
}
