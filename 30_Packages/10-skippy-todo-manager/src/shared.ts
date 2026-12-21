/**
 * What the todo manager's services share: who the actor is and what they may do, the household's
 * today, checking drafts, and mapping the access's records to this contract's types. Private to
 * the package.
 */
import {
  PhotoDraftRecord,
  PhotoUploadRecord,
  RepeatRuleRecord,
  type StaleVersion,
  type TodoRecord,
} from "@h4hkit/skippy-todo-access-contract";
import {
  type LocalDate,
  type PhotoDraft,
  Repeat,
  type RepeatRule,
  Todo,
  TodoChanged,
  TodoNotFound,
  TodoRejected,
} from "@h4hkit/skippy-todo-manager-contract";
import type { MemberRecord, UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { Config, DateTime, Effect, Option } from "effect";

// The actor -------------------------------------------------------------------------------------

export type Actor = Option.Option<MemberRecord>;

/** The actor, if they are an active member. */
export const actorOf = (members: UserAccessMembers["Service"], actorId: number) =>
  members
    .get(actorId)
    .pipe(
      Effect.orDie,
      Effect.map(Option.filter((member: MemberRecord) => member.status === "active")),
    );

/** Whether the actor is an active household manager. */
export const isManager = (actor: Actor) => Option.isSome(actor) && actor.value.role === "manager";

const idOf = (actor: Actor) => (Option.isSome(actor) ? actor.value.id : undefined);

/**
 * Who may edit or delete a todo (FR-4, 10, 16): the member's own only by them, managers included;
 * an assigned one only by managers; one up for grabs by whoever posted it until it is claimed, and
 * by managers at any time.
 */
export const mayChange = (actor: Actor, todo: TodoRecord) => {
  const id = idOf(actor);
  if (id === undefined) return false;
  switch (todo.hold) {
    case "own":
      return todo.holderId === id;
    case "assigned":
      return isManager(actor);
    case "open":
      return isManager(actor) || (todo.holderId === undefined && todo.createdBy === id);
  }
};

/** Who may check a todo off, or uncheck it: whoever holds it (FR-4, 10, 16). */
export const mayDo = (actor: Actor, todo: TodoRecord) =>
  idOf(actor) !== undefined && todo.holderId === idOf(actor);

// Today ------------------------------------------------------------------------------------------

/**
 * The household's time zone (`HOUSEHOLD_TIME_ZONE`, such as `America/Chicago`), for its today: due
 * and expire-by dates are days, not times. The server's own zone when it isn't set.
 */
export const HouseholdTimeZone = Config.String("HOUSEHOLD_TIME_ZONE").pipe(
  Config.withDefault(Intl.DateTimeFormat().resolvedOptions().timeZone),
);

/** Today, `YYYY-MM-DD`, in the zone. */
export const todayIn = (zone: string) =>
  Effect.map(DateTime.now, (now) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(DateTime.toDateUtc(now)),
  );

// Reading ----------------------------------------------------------------------------------------

/** Open after its expire-by date: it can't be checked off (FR-12). */
export const isExpired = (todo: TodoRecord, today: LocalDate) =>
  todo.state === "open" && todo.expiresOn !== undefined && todo.expiresOn < today;

const isOverdue = (todo: TodoRecord, today: LocalDate) =>
  todo.state === "open" && todo.dueOn !== undefined && todo.dueOn < today;

export const toTodo = (record: TodoRecord, today: LocalDate) =>
  new Todo({
    id: record.id,
    version: record.version,
    title: record.title,
    ...(record.note === undefined ? {} : { note: record.note }),
    ...(record.listId === undefined ? {} : { listId: record.listId }),
    hold: record.hold,
    ...(record.holderId === undefined ? {} : { holderId: record.holderId }),
    ...(record.assignedBy === undefined ? {} : { assignedBy: record.assignedBy }),
    ...(record.createdBy === undefined ? {} : { createdBy: record.createdBy }),
    ...(record.dueOn === undefined ? {} : { dueOn: record.dueOn }),
    ...(record.expiresOn === undefined ? {} : { expiresOn: record.expiresOn }),
    ...(record.rewardCents === undefined ? {} : { reward: record.rewardCents }),
    state: record.state,
    overdue: isOverdue(record, today),
    expired: isExpired(record, today),
    approved: record.approved,
    ...(record.doneAt === undefined ? {} : { doneAt: record.doneAt }),
    ...(record.doneBy === undefined ? {} : { doneBy: record.doneBy }),
    ...(record.sentBackReason === undefined ? {} : { sentBackReason: record.sentBackReason }),
    ...(record.repeat === undefined || record.repeat.ended
      ? {}
      : {
          repeat: new Repeat({
            kind: record.repeat.kind,
            weekdays: record.repeat.weekdays,
            every: record.repeat.every,
            leadDays: record.repeat.leadDays,
            ...(record.repeat.nextOn === undefined ? {} : { nextOn: record.repeat.nextOn }),
          }),
        }),
    ...(record.occursOn === undefined ? {} : { occursOn: record.occursOn }),
    photoIds: record.photoIds,
    ...(record.deleted ? { deletedAt: record.updatedAt } : {}),
    createdAt: record.createdAt,
  });

/** By date (due or expire-by; undated last), then oldest first. */
export const byDate = (a: TodoRecord, b: TodoRecord) => {
  const dateA = a.dueOn ?? a.expiresOn ?? "9999-12-31";
  const dateB = b.dueOn ?? b.expiresOn ?? "9999-12-31";
  return dateA.localeCompare(dateB) || a.id - b.id;
};

// Failures ----------------------------------------------------------------------------------------

export const notFound = (id: number) =>
  new TodoNotFound({ id, message: "That todo no longer exists." });
export const invalid = (message: string) => new TodoRejected({ reason: "invalid", message });
export const forbidden = (message: string) => new TodoRejected({ reason: "forbidden", message });

/** A change from a version that is no longer the latest: the member sees it as it is now (FR-8). */
export const changed = (today: LocalDate) => (error: StaleVersion) =>
  new TodoChanged({
    current: toTodo(error.current, today),
    message: "Someone changed this todo since you opened it. Here it is as it is now.",
  });

// Drafts -----------------------------------------------------------------------------------------

export const tidy = (text: string | undefined): string | undefined => {
  const result = text?.trim().replace(/\s+/g, " ");
  return result ? result : undefined;
};

/** The largest photo taken, in bytes. */
export const maxPhotoBytes = 10 * 1024 * 1024;

const photoProblem = (draft: PhotoDraft): string | undefined => {
  const upload = draft.upload;
  if (upload === undefined) return draft.photoId === undefined ? "A photo is missing." : undefined;
  return !upload.contentType.startsWith("image/")
    ? "A photo must be an image."
    : upload.bytes.length > maxPhotoBytes
      ? "A photo can be at most 10 MB."
      : upload.bytes.length === 0
        ? "The photo is empty."
        : undefined;
};

/** The photos as the access takes them, or why one can't be kept. */
export const checkPhotos = (drafts: ReadonlyArray<PhotoDraft>) =>
  Effect.gen(function* () {
    if (drafts.length > 10) return yield* invalid("A todo can have at most 10 photos.");
    for (const draft of drafts) {
      const problem = photoProblem(draft);
      if (problem) return yield* invalid(problem);
    }
    return drafts.map((draft) =>
      draft.upload
        ? new PhotoDraftRecord({
            upload: new PhotoUploadRecord({
              contentType: draft.upload.contentType,
              bytes: draft.upload.bytes,
            }),
          })
        : new PhotoDraftRecord({ photoId: draft.photoId ?? 0 }),
    );
  });

/** The shortest time between two occurrences, in days: the most days ahead one may appear. */
const intervalDays = (rule: RepeatRule): number => {
  const every = Math.max(1, rule.every);
  switch (rule.kind) {
    case "after_done":
      return every;
    case "weeks":
      return 7 * every;
    case "monthly":
      return 28 * every;
    case "yearly":
      return 365 * every;
    case "weekdays": {
      const days = [...new Set(rule.weekdays)].sort((a, b) => a - b);
      if (days.length <= 1) return 7;
      return Math.min(
        ...days.map((day, index) => {
          const next = days[(index + 1) % days.length] ?? day;
          return (next - day + 7) % 7 || 7;
        }),
      );
    }
  }
};

/** The repeat as the access takes it, or why it can't be kept (FR-28, 29). */
export const checkRule = (rule: RepeatRule) =>
  Effect.gen(function* () {
    if (rule.kind === "weekdays") {
      if (rule.weekdays.length === 0) return yield* invalid("Choose at least one weekday.");
      if (rule.weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
        return yield* invalid("A weekday is 0 (Sunday) to 6 (Saturday).");
      }
    }
    if (rule.every < 1 || rule.every > 366) {
      return yield* invalid("It repeats every 1 to 366 weeks, months, years or days.");
    }
    const most = intervalDays(rule);
    if (rule.leadDays < 0 || rule.leadDays > most) {
      return yield* invalid(`Each one can appear from 0 to ${most} days ahead.`);
    }
    return new RepeatRuleRecord({
      kind: rule.kind,
      weekdays: rule.kind === "weekdays" ? [...new Set(rule.weekdays)].sort((a, b) => a - b) : [],
      every: rule.every,
      leadDays: rule.leadDays,
    });
  });

/** The most a reward can be: $10,000. */
export const maxRewardCents = 1_000_000;

export const checkReward = (amount: number | undefined) =>
  amount === undefined
    ? Effect.succeed(undefined)
    : amount <= 0 || amount > maxRewardCents
      ? Effect.fail(invalid("A reward is more than $0 and at most $10,000."))
      : Effect.succeed(amount);
