import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { Label } from "@h4hkit/skippy-ui/components/label";
import type { Member } from "@h4hkit/skippy-account-manager-contract";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { addMember, pickMember } from "@/server/functions";

/**
 * Who is using this browser. There is no sign-in yet, so a member picks themselves; the first
 * visit to an empty household adds its first member.
 */
export function MemberPicker({ members }: { members: ReadonlyArray<Member> }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const pick = async (memberId: number) => {
    setBusy(true);
    await pickMember({ data: { memberId } });
    await router.invalidate();
    setBusy(false);
  };

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    const result = await addMember({ data: { displayName: name } });
    if (result.ok) {
      setName("");
      await router.invalidate();
    } else {
      setError(result.message);
    }
    setBusy(false);
  };

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-8 p-6">
      <div>
        <h1 className="text-3xl font-semibold">Skippy</h1>
        <p className="text-muted-foreground">The household calendar. Who's this?</p>
      </div>
      {members.length > 0 && (
        <ul className="grid gap-2" aria-label="Members">
          {members.map((member) => (
            <li key={member.id}>
              <Button
                variant="outline"
                size="lg"
                className="w-full justify-start text-base"
                disabled={busy}
                onClick={() => pick(member.id)}
              >
                {member.displayName}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="grid gap-2">
        <Label htmlFor="member-name">{members.length > 0 ? "Someone new" : "Your name"}</Label>
        <div className="flex gap-2">
          <Input
            id="member-name"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name"
            required
          />
          <Button type="submit" disabled={busy || name.trim() === ""}>
            Add
          </Button>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </form>
    </main>
  );
}
