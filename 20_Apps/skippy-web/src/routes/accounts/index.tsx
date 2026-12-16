import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { Label } from "@h4hkit/skippy-ui/components/label";
import { type Account, LinkStart, LinkUpdate } from "@h4hkit/skippy-account-manager-contract";
import { AccountCalendars, type SyncSummary } from "@h4hkit/skippy-calendar-manager-contract";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { DateTime, Schema } from "effect";
import { useEffect, useMemo, useState } from "react";
import { Header } from "@/components/header";
import { useSession } from "@/lib/session";
import { dateTimeLabel } from "@/lib/time";
import { decode, type Outcome } from "@/lib/wire";
import {
  AccountsView,
  beginLink,
  configure,
  discover,
  getAccounts,
  linkApple,
  syncNow,
  unlink,
  updateLink,
} from "@/server/functions";

type Search = { notice?: string };

export const Route = createFileRoute("/accounts/")({
  validateSearch: (search: Record<string, unknown>): Search =>
    typeof search.notice === "string" ? { notice: search.notice } : {},
  loader: async ({ context }) => {
    const view: unknown = await getAccounts();
    return { session: context.session, view };
  },
  component: Accounts,
});

const providerName = { google: "Google Calendar", apple: "iCloud Calendar" } as const;

const events = (count: number) => `${count} ${count === 1 ? "event" : "events"}`;

/** "40 events fetched, 3 added or changed, 1 removed", or "2 events fetched, no changes". */
const syncSummaryLabel = (sync: SyncSummary) => {
  const changes = [
    sync.addedOrChanged > 0 ? `${sync.addedOrChanged} added or changed` : undefined,
    sync.removed > 0 ? `${sync.removed} removed` : undefined,
  ].filter((each) => each !== undefined);
  return `${events(sync.fetched)} fetched, ${changes.length > 0 ? changes.join(", ") : "no changes"}`;
};

/** Tells one sync's result from the next: when it finished or failed, or why the account stopped. */
const syncResult = (calendars: AccountCalendars | undefined) =>
  [
    calendars?.lastSyncedAt && DateTime.toEpochMillis(calendars.lastSyncedAt),
    calendars?.syncFailedAt && DateTime.toEpochMillis(calendars.syncFailedAt),
    calendars?.lastError,
  ].join("|");

/**
 * Follows a sync that was just queued. The worker runs it, so the page reads the account again
 * every 2 seconds until its result changes, for at most 2 minutes.
 */
const useSyncing = (calendars: AccountCalendars | undefined) => {
  const router = useRouter();
  const [queued, setQueued] = useState<{ before: string; slow: boolean }>();
  const waiting = queued !== undefined && queued.before === syncResult(calendars);
  const polling = waiting && !queued.slow;
  useEffect(() => {
    if (!polling) return;
    const poll = setInterval(() => void router.invalidate(), 2_000);
    const giveUp = setTimeout(() => setQueued((now) => now && { ...now, slow: true }), 120_000);
    return () => {
      clearInterval(poll);
      clearTimeout(giveUp);
    };
  }, [polling, router]);
  return {
    state: waiting ? (queued.slow ? ("slow" as const) : ("syncing" as const)) : undefined,
    /** Starts following, from the account as it was when its sync was queued. */
    follow: (queuedFrom: AccountCalendars) =>
      setQueued({ before: syncResult(queuedFrom), slow: false }),
  };
};

/** What beginLink (where to go) or updateLink (where to go, or nothing missing) answers. */
const LinkNext = Schema.Union([LinkStart, LinkUpdate]);

/** Follows a link's first step: Google's consent page, or the Apple password form. */
const useLinking = () => {
  const [apple, setApple] = useState<{ instructionsUrl: string }>();
  const [error, setError] = useState<string>();
  const start = async (outcome: Outcome<unknown>) => {
    setError(undefined);
    if (!outcome.ok) return setError(outcome.message);
    const next = decode(LinkNext, outcome.value);
    if (next._tag === "upToDate") return;
    const start = next._tag === "linkStarted" ? next.start : next;
    if (start._tag === "redirect") window.location.assign(start.url);
    else setApple({ instructionsUrl: start.instructionsUrl });
  };
  return { apple, setApple, error, setError, start };
};

function Accounts() {
  const data = Route.useLoaderData();
  const session = useSession(data.session);
  const view = useMemo(
    () => (data.view === undefined ? undefined : decode(AccountsView, data.view)),
    [data.view],
  );
  const { notice } = Route.useSearch();
  const router = useRouter();
  const linking = useLinking();

  // The root route sends anyone not signed in to /sign-in first.
  if (!session.member || !view) return null;
  const linked = new Set(view.user.accounts.map((account) => account.provider));

  return (
    <div className="min-h-svh">
      <Header member={session.member} />
      <main className="mx-auto grid max-w-3xl gap-6 p-4">
        <h1 className="text-2xl font-semibold">Your calendar accounts</h1>
        {notice && <p className="rounded-md bg-muted p-3 text-sm">{notice}</p>}
        {view.user.accounts.map((account) => (
          <AccountCard
            key={account.id}
            account={account}
            calendars={view.calendars.find((each) => each.accountId === account.id)}
            onLinking={linking.start}
            onChanged={() => router.invalidate()}
          />
        ))}
        <section className="grid gap-3 rounded-lg border p-4">
          <h2 className="font-semibold">Link an account</h2>
          <p className="text-sm text-muted-foreground">
            Events from the calendars you choose show up here for the whole household. Skippy only
            reads them.
          </p>
          <div className="flex flex-wrap gap-2">
            {(["google", "apple"] as const).map((provider) => (
              <Button
                key={provider}
                variant="outline"
                disabled={linked.has(provider)}
                onClick={async () => linking.start(await beginLink({ data: { provider } }))}
              >
                {linked.has(provider)
                  ? `${providerName[provider]} linked`
                  : `Link ${providerName[provider]}`}
              </Button>
            ))}
          </div>
          {linking.error && (
            <p role="alert" className="text-sm text-destructive">
              {linking.error}
            </p>
          )}
          {linking.apple && (
            <AppleForm
              instructionsUrl={linking.apple.instructionsUrl}
              onDone={async () => {
                linking.setApple(undefined);
                await router.invalidate();
              }}
            />
          )}
        </section>
      </main>
    </div>
  );
}

/** Apple has no OAuth for CalDAV: the member makes an app-specific password and gives it here. */
function AppleForm({
  instructionsUrl,
  onDone,
}: {
  instructionsUrl: string;
  onDone: () => Promise<void>;
}) {
  const [appleId, setAppleId] = useState("");
  const [appPassword, setAppPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    const result = await linkApple({ data: { appleId, appPassword } });
    setBusy(false);
    // The password is never kept in the page once it has been sent.
    setAppPassword("");
    if (!result.ok) return setError(result.message);
    await onDone();
  };
  return (
    <form onSubmit={submit} className="grid gap-3 rounded-md bg-muted/50 p-3">
      <p className="text-sm">
        Make an app-specific password for Skippy at account.apple.com (Sign-In and Security →
        App-Specific Passwords), then enter it with your Apple ID.{" "}
        <a className="underline" href={instructionsUrl} target="_blank" rel="noreferrer">
          How to make one
        </a>
      </p>
      <div className="grid gap-1">
        <Label htmlFor="apple-id">Apple ID</Label>
        <Input
          id="apple-id"
          type="email"
          autoComplete="username"
          value={appleId}
          onChange={(e) => setAppleId(e.target.value)}
          required
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="apple-password">App-specific password</Label>
        <Input
          id="apple-password"
          type="password"
          autoComplete="off"
          placeholder="xxxx-xxxx-xxxx-xxxx"
          value={appPassword}
          onChange={(e) => setAppPassword(e.target.value)}
          required
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} className="justify-self-start">
        Link iCloud
      </Button>
    </form>
  );
}

function AccountCard({
  account,
  calendars,
  onLinking,
  onChanged,
}: {
  account: Account;
  calendars: AccountCalendars | undefined;
  onLinking: (outcome: Outcome<unknown>) => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<ReadonlyArray<number>>(
    () => calendars?.calendars.filter((c) => c.selected).map((c) => c.id) ?? [],
  );
  // Plain fields, not the SyncSettings instance, so the form can copy and change them.
  const [settings, setSettings] = useState(() => ({
    intervalMinutes: calendars?.settings?.intervalMinutes ?? 15,
    lookBackDays: calendars?.settings?.lookBackDays ?? 30,
    lookAheadDays: calendars?.settings?.lookAheadDays ?? 183,
  }));
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  const [busy, setBusy] = useState(false);
  const syncing = useSyncing(calendars);

  const act = async (
    action: () => Promise<Outcome<unknown>>,
    done: string | undefined,
    queuesSync = false,
  ) => {
    setBusy(true);
    setMessage(undefined);
    const result = await action();
    setBusy(false);
    if (!result.ok) return setMessage({ text: result.message, error: true });
    if (done !== undefined) setMessage({ text: done, error: false });
    // From the answer, not the page: a scheduled sync may have finished since the page was read.
    if (queuesSync) syncing.follow(decode(AccountCalendars, result.value));
    await onChanged();
  };

  const connected = account.status === "connected";
  const list = calendars?.calendars.filter((c) => !c.gone || c.selected) ?? [];

  return (
    <section
      className="grid gap-3 rounded-lg border p-4"
      aria-label={`${providerName[account.provider]} ${account.label}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{providerName[account.provider]}</h2>
        <span className="text-sm text-muted-foreground">{account.label}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-xs ${connected ? "bg-green-500/15 text-green-700" : "bg-destructive/15 text-destructive"}`}
        >
          {account.status === "connected"
            ? "Connected"
            : account.status === "failed"
              ? "Needs reconnecting"
              : "Being removed"}
        </span>
      </div>
      {account.lastError && <p className="text-sm text-destructive">{account.lastError}</p>}
      {account.missing.length > 0 && connected && (
        <p className="text-sm">
          Skippy needs more access ({account.missing.join(", ")}).{" "}
          <button
            type="button"
            className="underline"
            onClick={async () => onLinking(await updateLink({ data: { accountId: account.id } }))}
          >
            Approve it
          </button>
        </p>
      )}
      {account.status === "failed" && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={async () =>
              onLinking(await beginLink({ data: { provider: account.provider } }))
            }
          >
            Reconnect {providerName[account.provider]}
          </Button>
          <span className="text-sm text-muted-foreground">
            Its events stay until then, and its calendars and schedule carry on afterwards.
          </span>
        </div>
      )}
      {connected && (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() =>
                act(() => discover({ data: { accountId: account.id } }), "Calendars refreshed.")
              }
            >
              {list.length === 0 ? "Find calendars" : "Refresh calendars"}
            </Button>
            {calendars?.settings && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() =>
                  act(() => syncNow({ data: { accountId: account.id } }), undefined, true)
                }
              >
                Sync now
              </Button>
            )}
          </div>
          {syncing.state && (
            <p role="status" className="text-sm text-muted-foreground">
              {syncing.state === "syncing"
                ? "Syncing…"
                : "Still syncing. Refresh the page later to see the result."}
            </p>
          )}
          {calendars?.syncFailedAt && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              The last sync failed {dateTimeLabel(calendars.syncFailedAt)}
              {calendars.syncFailure ? `: ${calendars.syncFailure}` : "."}{" "}
              {calendars.nextSyncAt
                ? `Skippy tries again ${dateTimeLabel(calendars.nextSyncAt)}, or press Sync now.`
                : "Press Sync now to try again."}{" "}
              Events from the last good sync stay meanwhile.
            </p>
          )}
          {calendars?.lastSyncedAt && (
            <p className="text-xs text-muted-foreground">
              Last synced {dateTimeLabel(calendars.lastSyncedAt)}
              {calendars.lastSync ? `: ${syncSummaryLabel(calendars.lastSync)}` : ""}
              {calendars.nextSyncAt ? ` · next ${dateTimeLabel(calendars.nextSyncAt)}` : ""}
            </p>
          )}
          {list.length > 0 && (
            <form
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void act(
                  () =>
                    configure({
                      data: {
                        accountId: account.id,
                        calendarIds: selected.filter((id) =>
                          list.some((c) => c.id === id && !c.gone),
                        ),
                        settings,
                      },
                    }),
                  "Saved.",
                  // The first save syncs at once.
                  calendars?.settings === undefined,
                );
              }}
            >
              <fieldset className="grid gap-1">
                <legend className="mb-1 text-sm font-medium">Calendars to show</legend>
                {list.map((calendar) => (
                  <label key={calendar.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      disabled={calendar.gone}
                      checked={selected.includes(calendar.id)}
                      onChange={() =>
                        setSelected((s) =>
                          s.includes(calendar.id)
                            ? s.filter((id) => id !== calendar.id)
                            : [...s, calendar.id],
                        )
                      }
                    />
                    {calendar.color && (
                      <span
                        className="size-3 rounded-full"
                        style={{ backgroundColor: calendar.color }}
                      />
                    )}
                    {calendar.name}
                    {calendar.gone && (
                      <span className="text-muted-foreground">(no longer there)</span>
                    )}
                  </label>
                ))}
              </fieldset>
              <div className="grid grid-cols-3 gap-2">
                <NumberField
                  label="Sync every (minutes)"
                  min={5}
                  max={1440}
                  value={settings.intervalMinutes}
                  onChange={(v) => setSettings({ ...settings, intervalMinutes: v })}
                />
                <NumberField
                  label="Days back"
                  min={0}
                  max={365}
                  value={settings.lookBackDays}
                  onChange={(v) => setSettings({ ...settings, lookBackDays: v })}
                />
                <NumberField
                  label="Days ahead"
                  min={1}
                  max={365}
                  value={settings.lookAheadDays}
                  onChange={(v) => setSettings({ ...settings, lookAheadDays: v })}
                />
              </div>
              <Button type="submit" size="sm" disabled={busy} className="justify-self-start">
                Save
              </Button>
            </form>
          )}
        </>
      )}
      {message && (
        <p className={`text-sm ${message.error ? "text-destructive" : "text-muted-foreground"}`}>
          {message.text}
        </p>
      )}
      <div>
        <Button
          variant="destructive"
          size="sm"
          // Still enabled for one being removed: unlinking again finishes a removal that failed.
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Unlink ${account.label}? Its events leave the calendar.`)) {
              void act(() => unlink({ data: { accountId: account.id } }), "Unlinked.");
            }
          }}
        >
          Unlink
        </Button>
      </div>
    </section>
  );
}

function NumberField({
  label,
  min,
  max,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
}) {
  const id = `n-${label.replace(/\W+/g, "-")}`;
  return (
    <div className="grid gap-1">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        value={String(value)}
        onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))}
      />
    </div>
  );
}
