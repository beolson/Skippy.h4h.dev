import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { Label } from "@h4hkit/skippy-ui/components/label";
import {
  type Member,
  MemberColor,
  type MemberEdit,
  type MemberRole,
  type NewMember,
  type RemovedEvents,
} from "@h4hkit/skippy-account-manager-contract";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import type { Schema } from "effect";
import { useState } from "react";
import { Header } from "@/components/header";
import { MemberSwatch } from "@/components/member-swatch";
import { memberColors } from "@/lib/colors";
import { useSession } from "@/lib/session";
import { decode, type Outcome } from "@/lib/wire";
import { addMember, inviteMember, removeMember, updateMember } from "@/server/functions";
import { money } from "@/lib/todos";
import { BalancesView, getBalances } from "@/server/todos";

/** The household's members. Managers add, invite, change and remove them; others only see them. */
export const Route = createFileRoute("/household")({
  // Balances, so a manager sees any that isn't zero before removing a member (FR-46).
  loader: async ({ context }) => ({ session: context.session, balances: await getBalances() }),
  component: Household,
});

/** What removing members does to their todos and balances (FR-45, 46), for the confirmation. */
function TodoConsequences({ members }: { members: ReadonlyArray<Member> }) {
  const data = Route.useLoaderData();
  const balances = decode(BalancesView, data.balances);
  const owed = members.flatMap((member) => {
    const balance = balances.find((each) => each.memberId === member.id)?.balance ?? 0;
    return balance === 0 ? [] : [`${member.displayName}: ${money(balance)}`];
  });
  return (
    <>
      <p className="text-sm">
        Todos assigned to or claimed by them go up for grabs. Their own open todos, private lists
        and waiting suggestions are removed.
      </p>
      {owed.length > 0 && (
        <p role="note" className="rounded-md bg-amber-100 p-2 text-sm text-amber-950">
          Balance not zero — {owed.join(", ")}. It stays in their entries.
        </p>
      )}
    </>
  );
}

const signInLabel = {
  none: "Can't sign in",
  invited: "Invited",
  active: "Signed in",
} as const;

/** A change's input, as the server function takes it: it holds only strings and numbers, so is JSON. */
const asJson = (input: object) => input as Schema.Json;

/** A change to the household: a call to the server function that makes it. */
type Change = () => Promise<Outcome<unknown>>;

/** The changes a manager makes, each through its own server function. */
const changes = {
  add:
    (member: NewMember): Change =>
    () =>
      addMember({ data: asJson({ member }) }),
  update:
    (memberId: number, edit: MemberEdit): Change =>
    () =>
      updateMember({ data: asJson({ memberId, edit }) }),
  invite:
    (memberId: number, email: string): Change =>
    () =>
      inviteMember({ data: asJson({ memberId, email }) }),
  remove:
    (memberId: number, events: RemovedEvents): Change =>
    () =>
      removeMember({ data: asJson({ memberId, events }) }),
};

/** Makes a change; the error message to show, if it was refused. */
const useSend = () => {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const send = async (change: Change): Promise<string | undefined> => {
    setBusy(true);
    try {
      const result = await change();
      if (!result.ok) return result.message;
      await router.invalidate();
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, send };
};

function Household() {
  const data = Route.useLoaderData();
  const session = useSession(data.session);
  const [editing, setEditing] = useState<number | "new">();
  // Bulk changes, mostly for testing: undefined until the manager clicks Select.
  const [picked, setPicked] = useState<ReadonlySet<number>>();
  const me = session.member!; // the root route sends anyone not signed in to /sign-in first
  const isManager = me.role === "manager";
  const selected = editing === "new" ? undefined : session.active.find((m) => m.id === editing);

  return (
    <div className="min-h-svh">
      <Header member={me} />
      <main className="grid max-w-3xl gap-4 p-4">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-semibold">Household</h1>
          {isManager && (
            <>
              <Button
                className="ml-auto"
                variant="outline"
                onClick={() => setPicked(picked ? undefined : new Set())}
              >
                {picked ? "Done selecting" : "Select"}
              </Button>
              <Button onClick={() => setEditing("new")}>Add member</Button>
            </>
          )}
        </div>
        {!isManager && (
          <p className="text-sm text-muted-foreground">
            Only a household manager can add, change or remove members.
          </p>
        )}
        {isManager && picked && (
          <BulkActions
            members={session.active.filter((m) => picked.has(m.id))}
            all={session.active}
            onPick={setPicked}
          />
        )}
        <ul className="grid gap-2" aria-label="Members">
          {session.active.map((member) => (
            <li
              key={member.id}
              className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2"
            >
              {picked && (
                <input
                  type="checkbox"
                  aria-label={`Select ${member.displayName}`}
                  checked={picked.has(member.id)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(member.id);
                    else next.delete(member.id);
                    setPicked(next);
                  }}
                />
              )}
              <MemberSwatch member={member} size={14} />
              <div className="grid">
                <span className="font-medium">
                  {member.displayName}
                  {member.id === me.id && <span className="text-muted-foreground"> (you)</span>}
                </span>
                <span className="text-xs text-muted-foreground">
                  {member.email ?? "No email"} · {signInLabel[member.signIn]}
                  {member.role === "manager" && " · Manager"}
                </span>
              </div>
              {isManager && (
                <Button
                  className="ml-auto"
                  variant="outline"
                  size="sm"
                  aria-label={`Edit ${member.displayName}`}
                  onClick={() => setEditing(member.id)}
                >
                  Edit
                </Button>
              )}
            </li>
          ))}
        </ul>
      </main>
      {isManager && editing === "new" && (
        <AddMember active={session.active} onClose={() => setEditing(undefined)} />
      )}
      {isManager && selected && (
        <EditMember
          key={selected.id}
          member={selected}
          me={me}
          onClose={() => setEditing(undefined)}
        />
      )}
    </div>
  );
}

/**
 * Changes several members at once: one change per member, in turn, through the same server
 * functions as the edit panel, so every rule (no removing yourself or the last manager)
 * applies to each. Reports which were refused, and why.
 */
function BulkActions({
  members,
  all,
  onPick,
}: {
  members: ReadonlyArray<Member>;
  all: ReadonlyArray<Member>;
  onPick: (picked: ReadonlySet<number>) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [events, setEvents] = useState<"keep" | "remove">("keep");
  const [report, setReport] = useState<{ done: string; refused: ReadonlyArray<string> }>();
  const invited = members.filter((m) => m.signIn === "invited" && m.email !== undefined);

  const runAll = async (verb: string, each: ReadonlyArray<{ member: Member; change: Change }>) => {
    setBusy(true);
    setReport(undefined);
    const refused: Array<string> = [];
    try {
      for (const { member, change } of each) {
        const result = await change();
        if (!result.ok) refused.push(`${member.displayName}: ${result.message}`);
      }
    } finally {
      await router.invalidate();
      setBusy(false);
      setConfirming(false);
    }
    setReport({ done: `${verb} ${each.length - refused.length} of ${each.length}.`, refused });
    onPick(new Set());
  };

  const setRole = (role: MemberRole) =>
    runAll(
      role === "manager" ? "Made managers:" : "Made members:",
      members
        .filter((m) => m.role !== role)
        .map((member) => ({ member, change: changes.update(member.id, { role }) })),
    );

  return (
    <section
      aria-label="Selected members"
      className="grid gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{members.length} selected</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onPick(new Set(members.length === all.length ? [] : all.map((m) => m.id)))}
        >
          {members.length === all.length ? "Select none" : "Select all"}
        </Button>
        <span className="ml-auto" />
        <Button
          variant="outline"
          size="sm"
          disabled={busy || members.length === 0}
          onClick={() => setRole("member")}
        >
          Make members
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={busy || members.length === 0}
          onClick={() => setRole("manager")}
        >
          Make managers
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={busy || invited.length === 0}
          onClick={() =>
            runAll(
              "Invitations sent:",
              invited.map((member) => ({
                member,
                change: changes.invite(member.id, member.email!),
              })),
            )
          }
        >
          Resend invitations
        </Button>
        <Button
          variant="destructive"
          size="sm"
          disabled={busy || members.length === 0}
          onClick={() => setConfirming(true)}
        >
          Remove…
        </Button>
      </div>
      {confirming && (
        <div className="grid gap-2 border-t pt-2">
          <p>
            Remove {members.length} {members.length === 1 ? "member" : "members"}? They won't be
            able to sign in, and their linked calendars stop syncing. What happens to their events?
          </p>
          <TodoConsequences members={members} />
          <fieldset className="grid gap-1">
            <legend className="sr-only">Their events</legend>
            <label className="flex items-center gap-1.5">
              <input
                type="radio"
                name="bulk-events"
                checked={events === "keep"}
                onChange={() => setEvents("keep")}
              />
              Keep their events on the calendar
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="radio"
                name="bulk-events"
                checked={events === "remove"}
                onChange={() => setEvents("remove")}
              />
              Remove their events
            </label>
          </fieldset>
          <div className="flex gap-2">
            <Button
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() =>
                runAll(
                  "Removed",
                  members.map((member) => ({
                    member,
                    change: changes.remove(member.id, events),
                  })),
                )
              }
            >
              Remove {members.length}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {busy && <p className="text-muted-foreground">Working…</p>}
      {report && (
        <div role="status" className="grid gap-1">
          <p>{report.done}</p>
          {report.refused.length > 0 && (
            <ul className="list-disc pl-5 text-destructive">
              {report.refused.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** The palette, as radio buttons. */
function ColorPicker({
  value,
  onChange,
  taken,
}: {
  value: MemberColor;
  onChange: (color: MemberColor) => void;
  taken: ReadonlySet<MemberColor>;
}) {
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-sm font-medium">Color</legend>
      <div className="flex flex-wrap gap-2">
        {MemberColor.literals.map((color) => (
          <label
            key={color}
            title={`${memberColors[color].label}${taken.has(color) ? " (in use)" : ""}`}
            className="relative cursor-pointer"
          >
            <input
              type="radio"
              name="color"
              value={color}
              aria-label={memberColors[color].label}
              checked={value === color}
              onChange={() => onChange(color)}
              className="peer sr-only"
            />
            <span
              className="block size-7 rounded-full ring-offset-2 peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
              style={{ backgroundColor: memberColors[color].hex }}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function RolePicker({
  value,
  onChange,
}: {
  value: MemberRole;
  onChange: (role: MemberRole) => void;
}) {
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-sm font-medium">Role</legend>
      <div className="flex gap-4 text-sm">
        {(["member", "manager"] as const).map((role) => (
          <label key={role} className="flex items-center gap-1.5">
            <input
              type="radio"
              name="role"
              value={role}
              checked={value === role}
              onChange={() => onChange(role)}
            />
            {role === "manager" ? "Manager" : "Member"}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A side panel, as the event editor is. */
function Panel({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <aside
      aria-label={title}
      className="fixed inset-y-0 right-0 z-10 grid w-full max-w-md content-start gap-4 overflow-y-auto border-l bg-background p-4 shadow-lg"
    >
      <div className="flex items-center">
        <h2 className="text-lg font-semibold">{title}</h2>
        <Button className="ml-auto" variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
      {children}
    </aside>
  );
}

function AddMember({ active, onClose }: { active: ReadonlyArray<Member>; onClose: () => void }) {
  const taken = new Set(active.map((m) => m.color));
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole>("member");
  const [color, setColor] = useState<MemberColor>(
    () => MemberColor.literals.find((each) => !taken.has(each)) ?? "slate",
  );
  const [error, setError] = useState<string>();
  const { busy, send } = useSend();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(undefined);
    const trimmed = email.trim();
    const message = await send(
      changes.add({ displayName, role, color, ...(trimmed ? { email: trimmed } : {}) }),
    );
    if (message) setError(message);
    else onClose();
  };

  return (
    <Panel title="Add member" onClose={onClose}>
      <form className="grid gap-4" onSubmit={submit}>
        <div className="grid gap-1">
          <Label htmlFor="member-name">Name</Label>
          <Input
            id="member-name"
            value={displayName}
            maxLength={60}
            required
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="member-email">Email</Label>
          <Input
            id="member-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            With an email, they're invited at once: Microsoft emails them, and they sign in with
            Google or a code. Leave it empty for someone who won't sign in, such as a young child.
          </p>
        </div>
        <ColorPicker value={color} onChange={setColor} taken={taken} />
        <RolePicker value={role} onChange={setRole} />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy || displayName.trim() === ""}>
          {email.trim() ? "Add and invite" : "Add"}
        </Button>
      </form>
    </Panel>
  );
}

function EditMember({ member, me, onClose }: { member: Member; me: Member; onClose: () => void }) {
  const [displayName, setDisplayName] = useState(member.displayName);
  const [color, setColor] = useState<MemberColor>(member.color);
  const [role, setRole] = useState<MemberRole>(member.role);
  const [email, setEmail] = useState(member.email ?? "");
  const [events, setEvents] = useState<"keep" | "remove">("keep");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const { busy, send } = useSend();

  const run = async (change: Change, done?: string) => {
    setError(undefined);
    setNotice(undefined);
    const message = await send(change);
    if (message) setError(message);
    else if (done) setNotice(done);
    else onClose();
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    void run(
      changes.update(member.id, {
        ...(displayName !== member.displayName ? { displayName } : {}),
        ...(color !== member.color ? { color } : {}),
        ...(role !== member.role ? { role } : {}),
      }),
    );
  };

  const canChangeEmail = member.signIn !== "active";

  return (
    <Panel title={`Edit ${member.displayName}`} onClose={onClose}>
      <form className="grid gap-4" onSubmit={save}>
        <div className="grid gap-1">
          <Label htmlFor="member-name">Name</Label>
          <Input
            id="member-name"
            value={displayName}
            maxLength={60}
            required
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </div>
        <ColorPicker value={color} onChange={setColor} taken={new Set()} />
        <RolePicker value={role} onChange={setRole} />
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </form>

      <section className="grid gap-2 border-t pt-4" aria-label="Invitation">
        <h3 className="text-sm font-medium">Invitation</h3>
        {canChangeEmail ? (
          <>
            <Label htmlFor="invite-email">Email</Label>
            <Input
              id="invite-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Button
              variant="outline"
              disabled={busy || email.trim() === ""}
              onClick={() =>
                run(changes.invite(member.id, email.trim()), `Invitation sent to ${email.trim()}.`)
              }
            >
              {member.signIn === "invited" ? "Send the invitation again" : "Invite"}
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Signs in as {member.email}. A member's email can't change once they've signed in.
          </p>
        )}
      </section>

      {member.id !== me.id && (
        <section className="grid gap-2 border-t pt-4" aria-label="Remove">
          <h3 className="text-sm font-medium">Remove from the household</h3>
          {!confirming ? (
            <Button variant="destructive" onClick={() => setConfirming(true)}>
              Remove {member.displayName}…
            </Button>
          ) : (
            <>
              <p className="text-sm">
                {member.displayName} won't be able to sign in, and their linked calendars stop
                syncing. What happens to their events?
              </p>
              <TodoConsequences members={[member]} />
              <fieldset className="grid gap-1 text-sm">
                <legend className="sr-only">Their events</legend>
                <label className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="events"
                    checked={events === "keep"}
                    onChange={() => setEvents("keep")}
                  />
                  Keep their events on the calendar
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="events"
                    checked={events === "remove"}
                    onChange={() => setEvents("remove")}
                  />
                  Remove their events
                </label>
              </fieldset>
              <div className="flex gap-2">
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() => run(changes.remove(member.id, events))}
                >
                  Remove
                </Button>
                <Button variant="ghost" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </div>
            </>
          )}
        </section>
      )}

      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </Panel>
  );
}
