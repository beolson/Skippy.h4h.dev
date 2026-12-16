import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import { Label } from "@h4hkit/skippy-ui/components/label";
import type { Member } from "@h4hkit/skippy-account-manager-contract";
import { CalendarEvent, EventDraft } from "@h4hkit/skippy-calendar-manager-contract";
import { useEffect, useState } from "react";
import { DateTime, Schema } from "effect";
import {
  dateTimeLabel,
  fromDayInput,
  fromLocalInput,
  nextDayInput,
  previousDayInput,
  toDayInput,
  toLocalInput,
} from "@/lib/time";
import { decode, encode, type Outcome } from "@/lib/wire";
import {
  AssignEventInput,
  assignEvent,
  CreateEventInput,
  createEvent,
  deleteEvent,
  EventIdInput,
  getEvent,
  restoreEvent,
  UpdateEventInput,
  updateEvent,
} from "@/server/functions";

const providerName = { local: "this app", google: "Google Calendar", apple: "iCloud" } as const;

/** Each change to an event, through its own server function. Drafts hold dates, so are encoded. */
const changes = {
  create: (draft: EventDraft) => () => createEvent({ data: encode(CreateEventInput, { draft }) }),
  update: (eventId: number, draft: EventDraft) => () =>
    updateEvent({ data: encode(UpdateEventInput, { eventId, draft }) }),
  delete: (eventId: number) => () => deleteEvent({ data: encode(EventIdInput, { eventId }) }),
  restore: (eventId: number) => () => restoreEvent({ data: encode(EventIdInput, { eventId }) }),
  assign: (eventId: number, memberIds: ReadonlyArray<number>) => () =>
    assignEvent({ data: encode(AssignEventInput, { eventId, memberIds }) }),
};

type Draft = {
  title: string;
  allDay: boolean;
  start: string;
  end: string;
  location: string;
  notes: string;
  members: ReadonlyArray<number>;
};

const blank = (day: string, memberId: number): Draft => ({
  title: "",
  allDay: false,
  start: `${day}T09:00`,
  end: `${day}T10:00`,
  location: "",
  notes: "",
  members: [memberId],
});

const fromEvent = (event: CalendarEvent): Draft => ({
  title: event.title,
  allDay: event.allDay,
  start: event.allDay ? toDayInput(event.start) : toLocalInput(event.start),
  // The form shows an all-day event's last day; it is stored as the day after.
  end: event.allDay ? previousDayInput(toDayInput(event.end)) : toLocalInput(event.end),
  location: event.location ?? "",
  notes: event.notes ?? "",
  members: event.members,
});

/**
 * Creates an event, or shows one: its fields, who it's assigned to, and its history. Events that
 * came from Google or iCloud are changed there; here they can only be assigned.
 */
export function EventEditor({
  eventId,
  day,
  me,
  members,
  active,
  onClose,
  onChanged,
}: {
  eventId?: number;
  day: string;
  me: Member;
  members: ReadonlyArray<Member>; // everyone, for names in the history
  active: ReadonlyArray<Member>; // those who can be tagged
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [event, setEvent] = useState<CalendarEvent>();
  const [draft, setDraft] = useState<Draft>(() => blank(day, me.id));
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (eventId === undefined) return;
    // A load that was replaced (another event, or React's second run in dev) is ignored: answering
    // late, it would overwrite what has been typed since.
    let replaced = false;
    void getEvent({ data: { id: eventId } }).then((json) => {
      if (replaced) return;
      if (json === null) return setError("That event no longer exists.");
      const loaded = decode(CalendarEvent, json);
      setEvent(loaded);
      setDraft(fromEvent(loaded));
    });
    return () => {
      replaced = true;
    };
  }, [eventId]);

  const readOnly = event !== undefined && event.provider !== "local";
  const nameOf = (id: number | undefined) =>
    id === undefined ? "a sync" : (members.find((m) => m.id === id)?.displayName ?? "someone");

  const send = async (change: () => Promise<Outcome<Schema.Json>>) => {
    setBusy(true);
    setError(undefined);
    const result = await change();
    setBusy(false);
    if (!result.ok) return setError(result.message);
    const changed = decode(CalendarEvent, result.value);
    await onChanged();
    if (eventId === undefined) return onClose();
    // Reload, to show the new version in the history.
    const json = await getEvent({ data: { id: changed.id } });
    if (json !== null) {
      const loaded = decode(CalendarEvent, json);
      setEvent(loaded);
      setDraft(fromEvent(loaded));
    }
  };

  // DateTimes, as the command's schema holds them: the codec turns them into ISO strings. Throws on
  // a date the browser can't read.
  const toDraft = () =>
    new EventDraft({
      title: draft.title.trim(),
      allDay: draft.allDay,
      start: DateTime.makeUnsafe(
        draft.allDay ? fromDayInput(draft.start) : fromLocalInput(draft.start),
      ),
      end: DateTime.makeUnsafe(
        draft.allDay ? fromDayInput(nextDayInput(draft.end)) : fromLocalInput(draft.end),
      ),
      ...(draft.location.trim() ? { location: draft.location.trim() } : {}),
      ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
      members: draft.members,
    });

  const save = (submit: React.FormEvent) => {
    submit.preventDefault();
    if (readOnly && event) {
      return send(changes.assign(event.id, draft.members));
    }
    if (draft.title.trim() === "") return setError("An event needs a title.");
    try {
      const values = toDraft();
      return send(event ? changes.update(event.id, values) : changes.create(values));
    } catch {
      return setError("Those dates aren't valid.");
    }
  };

  const toggleMember = (id: number) =>
    setDraft((d) => ({
      ...d,
      members: d.members.includes(id) ? d.members.filter((m) => m !== id) : [...d.members, id],
    }));

  const switchAllDay = (allDay: boolean) =>
    setDraft((d) => ({
      ...d,
      allDay,
      start: allDay ? d.start.slice(0, 10) : `${d.start.slice(0, 10)}T09:00`,
      end: allDay ? d.end.slice(0, 10) : `${d.end.slice(0, 10)}T10:00`,
    }));

  return (
    <aside
      className="fixed inset-y-0 right-0 z-10 flex w-full max-w-md flex-col gap-4 overflow-y-auto border-l bg-background p-5 shadow-xl"
      aria-label={event ? "Event" : "New event"}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">
          {event ? (event.deleted ? "Deleted event" : "Event") : "New event"}
        </h2>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
      {readOnly && (
        <p className="rounded-md bg-muted p-2 text-sm">
          From {providerName[event.provider]}. Change it there; here you can choose who it's for.
        </p>
      )}
      <form onSubmit={save} className="grid gap-3">
        <div className="grid gap-1">
          <Label htmlFor="event-title">Title</Label>
          <Input
            id="event-title"
            value={draft.title}
            disabled={readOnly}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.allDay}
            disabled={readOnly}
            onChange={(e) => switchAllDay(e.target.checked)}
          />
          All day
        </label>
        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1">
            <Label htmlFor="event-start">{draft.allDay ? "First day" : "Starts"}</Label>
            <Input
              id="event-start"
              type={draft.allDay ? "date" : "datetime-local"}
              value={draft.start}
              disabled={readOnly}
              onChange={(e) => setDraft({ ...draft, start: e.target.value })}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="event-end">{draft.allDay ? "Last day" : "Ends"}</Label>
            <Input
              id="event-end"
              type={draft.allDay ? "date" : "datetime-local"}
              value={draft.end}
              disabled={readOnly}
              onChange={(e) => setDraft({ ...draft, end: e.target.value })}
            />
          </div>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="event-location">Where</Label>
          <Input
            id="event-location"
            value={draft.location}
            disabled={readOnly}
            onChange={(e) => setDraft({ ...draft, location: e.target.value })}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="event-notes">Notes</Label>
          <textarea
            id="event-notes"
            className="min-h-20 rounded-lg border bg-transparent px-2.5 py-1.5 text-sm disabled:opacity-50"
            value={draft.notes}
            disabled={readOnly}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
          />
        </div>
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-sm font-medium">For</legend>
          <div className="flex flex-wrap gap-3">
            {[
              ...active,
              // A removed member still tagged here stays visible, so the tag can be taken off.
              ...members.filter((m) => m.status === "removed" && draft.members.includes(m.id)),
            ].map((member) => (
              <label key={member.id} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={draft.members.includes(member.id)}
                  disabled={event?.deleted}
                  onChange={() => toggleMember(member.id)}
                />
                {member.displayName}
              </label>
            ))}
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          {!event?.deleted && (
            <Button type="submit" disabled={busy}>
              {event ? "Save" : "Add event"}
            </Button>
          )}
          {event && !readOnly && !event.deleted && (
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => send(changes.delete(event.id))}
            >
              Delete
            </Button>
          )}
          {event?.deleted && !readOnly && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => send(changes.restore(event.id))}
            >
              Restore
            </Button>
          )}
        </div>
      </form>
      {event?.history && event.history.length > 0 && (
        <section className="grid gap-2">
          <h3 className="text-sm font-semibold">History</h3>
          <ol className="grid gap-2 text-sm">
            {[...event.history].reverse().map((entry) => (
              <li key={entry.version} className="rounded-md border p-2">
                <div className="text-muted-foreground">
                  {dateTimeLabel(entry.updatedAt)} · {nameOf(entry.updatedBy)}
                </div>
                <div>
                  {entry.version === 1 && entry.changes.length === 0
                    ? "Created"
                    : entry.changes.map((change) => change.field).join(", ") || "Created"}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </aside>
  );
}
