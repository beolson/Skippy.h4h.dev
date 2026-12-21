import type { Member } from "@h4hkit/skippy-account-manager-contract";
import { Button } from "@h4hkit/skippy-ui/components/button";
import { Input } from "@h4hkit/skippy-ui/components/input";
import {
  PhotoDraft,
  type PhotoUpload,
  RepeatRule,
  type RepeatScope,
  SuggestionDraft,
  type Todo,
  TodoDraft,
  type TodoList,
} from "@h4hkit/skippy-todo-manager-contract";
import { useRef, useState } from "react";
import { toPhotoUpload } from "@/lib/kitchen";
import { parseMoney, weekdayNames } from "@/lib/todos";
import { photoUrl } from "./todo-photos";

/** Who a new todo is for. */
export type For =
  | { kind: "own" }
  | { kind: "post" }
  | { kind: "assign"; memberId: number }
  | { kind: "suggest"; memberId: number };

export type Submitted =
  | { kind: "own" | "post"; draft: TodoDraft }
  | { kind: "assign"; memberId: number; draft: TodoDraft }
  | { kind: "suggest"; memberId: number; draft: SuggestionDraft }
  | { kind: "edit"; draft: TodoDraft; scope: RepeatScope };

const selectClass = "h-8 rounded-md border bg-background px-2 text-sm";

const forValue = (each: For) =>
  each.kind === "assign" || each.kind === "suggest" ? `${each.kind}:${each.memberId}` : each.kind;
const parseFor = (value: string): For => {
  const [kind, id] = value.split(":");
  if (kind === "assign" || kind === "suggest") return { kind, memberId: Number(id) };
  return { kind: kind === "post" ? "post" : "own" };
};

/**
 * Adds a todo or changes one (FR-1): a title, and in "More" a note, photos, a list, a due or an
 * expire-by date, a repeat (FR-28, 29) and, for a manager's assigned or up-for-grabs todo, a
 * reward (FR-13, 17). A new one can be the member's own, up for grabs, assigned to a member by a
 * manager (FR-9), or suggested to another member (FR-33).
 */
export function TodoForm({
  me,
  members,
  lists,
  todo,
  listId: presetList,
  busy,
  onSubmit,
  onCancel,
}: {
  me: Member;
  members: ReadonlyArray<Member>;
  /** The lists a todo can go on: not archived (FR-42). */
  lists: ReadonlyArray<TodoList>;
  /** The todo being changed; a new one when none. */
  todo?: Todo;
  listId?: number;
  busy: boolean;
  onSubmit: (submitted: Submitted) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const isManager = me.role === "manager";
  const [title, setTitle] = useState(todo?.title ?? "");
  const [target, setTarget] = useState<For>({ kind: "own" });
  const [note, setNote] = useState(todo?.note ?? "");
  const [dateKind, setDateKind] = useState<"none" | "due" | "expires">(
    todo?.expiresOn ? "expires" : todo?.dueOn ? "due" : "none",
  );
  const [date, setDate] = useState(todo?.expiresOn ?? todo?.dueOn ?? "");
  const [listId, setListId] = useState(String(todo?.listId ?? presetList ?? ""));
  const [kept, setKept] = useState<ReadonlyArray<number>>(todo?.photoIds ?? []);
  const [uploads, setUploads] = useState<ReadonlyArray<PhotoUpload>>([]);
  const [repeats, setRepeats] = useState(todo?.repeat !== undefined);
  const [kind, setKind] = useState<RepeatRule["kind"]>(todo?.repeat?.kind ?? "weeks");
  const [weekdays, setWeekdays] = useState<ReadonlyArray<number>>(todo?.repeat?.weekdays ?? []);
  const [every, setEvery] = useState(String(todo?.repeat?.every ?? 1));
  const [lead, setLead] = useState(String(todo?.repeat?.leadDays ?? 0));
  const [reward, setReward] = useState("");
  const [scope, setScope] = useState<RepeatScope>("one");
  const [problem, setProblem] = useState<string>();
  const [fileInput, setFileInput] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  const editing = todo !== undefined;
  const suggesting = target.kind === "suggest";
  const rewardable = isManager && (target.kind === "assign" || target.kind === "post");
  const others = members.filter((each) => each.id !== me.id && each.status === "active");
  const openLists = lists.filter((each) => !each.archived || String(each.id) === listId);

  const reset = () => {
    setTitle("");
    setNote("");
    setDateKind("none");
    setDate("");
    setListId(String(presetList ?? ""));
    setKept([]);
    setUploads([]);
    setRepeats(false);
    setReward("");
    setFileInput((n) => n + 1);
    formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  };

  const submit = async () => {
    setProblem(undefined);
    const photos = [
      ...kept.map((photoId) => new PhotoDraft({ photoId })),
      ...uploads.map((upload) => new PhotoDraft({ upload })),
    ];
    const dated = dateKind !== "none" && date !== "";
    if (suggesting) {
      const draft = new SuggestionDraft({
        title,
        ...(note.trim() ? { note } : {}),
        ...(dated ? { dueOn: date } : {}),
        photos,
      });
      if (await onSubmit({ kind: "suggest", memberId: target.memberId, draft })) reset();
      return;
    }
    const cents = rewardable && reward.trim() ? parseMoney(reward) : undefined;
    if (rewardable && reward.trim() && cents === undefined) {
      setProblem("A reward is an amount, such as 5 or 2.50.");
      return;
    }
    const draft = new TodoDraft({
      title,
      ...(note.trim() ? { note } : {}),
      ...(listId ? { listId: Number(listId) } : {}),
      ...(dated && dateKind === "due" ? { dueOn: date } : {}),
      ...(dated && dateKind === "expires" ? { expiresOn: date } : {}),
      ...(cents === undefined ? {} : { reward: cents }),
      photos,
      ...(repeats && (!editing || scope === "later" || todo?.repeat === undefined)
        ? {
            repeat: new RepeatRule({
              kind,
              weekdays: kind === "weekdays" ? weekdays : [],
              every: Number(every) || 1,
              leadDays: Number(lead) || 0,
            }),
          }
        : {}),
    });
    const ok = await onSubmit(
      editing
        ? { kind: "edit", draft, scope }
        : target.kind === "assign"
          ? { kind: "assign", memberId: target.memberId, draft }
          : { kind: target.kind === "post" ? "post" : "own", draft },
    );
    if (ok && !editing) reset();
  };

  return (
    <form
      ref={formRef}
      aria-label={editing ? "Change the todo" : "Add a todo"}
      className="grid gap-2 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-48 flex-1 gap-1 text-sm">
          <span className="font-medium">Todo</span>
          <Input
            aria-label="Title"
            placeholder="What needs doing?"
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        {!editing && (
          <label className="grid gap-1 text-sm">
            <span className="font-medium">For</span>
            <select
              aria-label="For"
              className={selectClass}
              value={forValue(target)}
              onChange={(e) => setTarget(parseFor(e.target.value))}
            >
              <option value="own">Me</option>
              <option value="post">Up for grabs</option>
              {isManager &&
                members
                  .filter((each) => each.status === "active")
                  .map((each) => (
                    <option key={`a${each.id}`} value={`assign:${each.id}`}>
                      Assign to {each.displayName}
                    </option>
                  ))}
              {others.map((each) => (
                <option key={`s${each.id}`} value={`suggest:${each.id}`}>
                  Suggest to {each.displayName}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button type="submit" disabled={busy || title.trim() === ""}>
          {editing ? "Save" : suggesting ? "Suggest" : "Add"}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      <details open={editing}>
        <summary className="cursor-pointer text-sm text-muted-foreground">
          More: note, date, list, photos, repeat{isManager ? ", reward" : ""}
        </summary>
        <div className="mt-2 grid gap-3">
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Note</span>
            <textarea
              aria-label="Note"
              className="min-h-16 rounded-md border bg-background p-2 text-sm"
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Date</span>
              <select
                aria-label="Kind of date"
                className={selectClass}
                value={suggesting && dateKind === "expires" ? "due" : dateKind}
                onChange={(e) => setDateKind(e.target.value as typeof dateKind)}
              >
                <option value="none">No date</option>
                <option value="due">Due</option>
                {!suggesting && <option value="expires">Expires after</option>}
              </select>
            </label>
            {dateKind !== "none" && (
              <Input
                aria-label="Date"
                type="date"
                className="w-40"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            )}
            {!suggesting && (
              <label className="grid gap-1 text-sm">
                <span className="font-medium">List</span>
                <select
                  aria-label="List"
                  className={selectClass}
                  value={listId}
                  onChange={(e) => setListId(e.target.value)}
                >
                  <option value="">No list</option>
                  {openLists.map((each) => (
                    <option key={each.id} value={each.id}>
                      {each.name}
                      {each.private ? " (private)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {rewardable && (
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Reward ($)</span>
                <Input
                  aria-label="Reward"
                  inputMode="decimal"
                  className="w-24"
                  placeholder="0.00"
                  value={reward}
                  onChange={(e) => setReward(e.target.value)}
                />
              </label>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {kept.map((photoId) => (
              <span key={photoId} className="flex items-center gap-1">
                <img src={photoUrl(photoId)} alt="" className="size-12 rounded object-cover" />
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setKept(kept.filter((each) => each !== photoId))}
                >
                  Remove photo
                </Button>
              </span>
            ))}
            <label className="grid gap-1">
              <span className="font-medium">Photos</span>
              <input
                key={fileInput}
                aria-label="Photos"
                type="file"
                accept="image/*"
                multiple
                onChange={async (e) => {
                  const files = [...(e.target.files ?? [])];
                  setUploads(await Promise.all(files.map(toPhotoUpload)));
                }}
              />
            </label>
          </div>
          {!suggesting && (
            <fieldset className="grid gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={repeats}
                  disabled={editing && todo?.repeat === undefined}
                  onChange={(e) => setRepeats(e.target.checked)}
                />
                <span className="font-medium">Repeats</span>
              </label>
              {repeats && (!editing || scope === "later") && (
                <div className="flex flex-wrap items-end gap-2">
                  <select
                    aria-label="Repeats how"
                    className={selectClass}
                    value={kind}
                    onChange={(e) => setKind(e.target.value as RepeatRule["kind"])}
                  >
                    <option value="weekdays">On weekdays</option>
                    <option value="weeks">Every few weeks</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                    <option value="after_done">Days after it's done</option>
                  </select>
                  {kind === "weekdays" ? (
                    <span className="flex flex-wrap gap-2">
                      {weekdayNames.map((name, day) => (
                        <label key={name} className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={weekdays.includes(day)}
                            onChange={(e) =>
                              setWeekdays(
                                e.target.checked
                                  ? [...weekdays, day]
                                  : weekdays.filter((each) => each !== day),
                              )
                            }
                          />
                          {name}
                        </label>
                      ))}
                    </span>
                  ) : (
                    <label className="grid gap-1">
                      <span>
                        Every (
                        {kind === "weeks"
                          ? "weeks"
                          : kind === "monthly"
                            ? "months"
                            : kind === "yearly"
                              ? "years"
                              : "days"}
                        )
                      </span>
                      <Input
                        aria-label="Every"
                        type="number"
                        min={1}
                        className="w-20"
                        value={every}
                        onChange={(e) => setEvery(e.target.value)}
                      />
                    </label>
                  )}
                  <label className="grid gap-1">
                    <span>Days ahead it appears</span>
                    <Input
                      aria-label="Days ahead"
                      type="number"
                      min={0}
                      className="w-20"
                      value={lead}
                      onChange={(e) => setLead(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </fieldset>
          )}
          {editing && todo?.repeat && (
            <fieldset className="flex flex-wrap gap-3 text-sm" aria-label="Change which">
              <label className="flex items-center gap-1">
                <input
                  type="radio"
                  name="scope"
                  checked={scope === "one"}
                  onChange={() => setScope("one")}
                />
                Just this one
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="radio"
                  name="scope"
                  checked={scope === "later"}
                  onChange={() => setScope("later")}
                />
                This and all later ones
              </label>
            </fieldset>
          )}
        </div>
      </details>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </form>
  );
}
