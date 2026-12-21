import { ResourceAccess } from "@h4hkit/service-ifx";
import { type DateTime, type Effect, type Option, Schema } from "effect";

/** A calendar day, `YYYY-MM-DD`, in the household's own time. */
export const LocalDate = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/));
export type LocalDate = typeof LocalDate.Type;

/** How a todo is held, the codes of the `holds` lookup. `open` is up for grabs, claimed once it has a holder. */
export const TodoHold = Schema.Literals(["own", "assigned", "open"]);
export type TodoHold = typeof TodoHold.Type;

/** A todo's stored state, the codes of the `todo_states` lookup. Overdue and expired are read from the dates. */
export const TodoState = Schema.Literals(["open", "waiting", "done", "missed"]);
export type TodoState = typeof TodoState.Type;

/** How a todo repeats, the codes of the `repeat_kinds` lookup (FR-28). */
export const RepeatKind = Schema.Literals(["weekdays", "weeks", "monthly", "yearly", "after_done"]);
export type RepeatKind = typeof RepeatKind.Type;

/** A ledger entry's kind, the codes of the `entry_kinds` lookup. */
export const EntryKind = Schema.Literals(["reward", "payment", "adjustment"]);
export type EntryKind = typeof EntryKind.Type;

/** The todo module's storage failed. `message` says what; `cause` is for logs and traces. */
export class TodoAccessError extends Schema.TaggedError<TodoAccessError>()("TodoAccessError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

// Photos ---------------------------------------------------------------------------------------

/** A photo being uploaded. */
export class PhotoUploadRecord extends Schema.Class<PhotoUploadRecord>("PhotoUploadRecord")({
  contentType: Schema.String,
  bytes: Schema.Uint8Array,
}) {}

/** One of a todo's photos: one it already has (`photoId`), or a new upload. */
export class PhotoDraftRecord extends Schema.Class<PhotoDraftRecord>("PhotoDraftRecord")({
  photoId: Schema.optional(Schema.Int),
  upload: Schema.optional(PhotoUploadRecord),
}) {}

export class PhotoRecord extends Schema.Class<PhotoRecord>("PhotoRecord")({
  id: Schema.Int,
  contentType: Schema.String,
  bytes: Schema.Uint8Array,
}) {}

// Todos ----------------------------------------------------------------------------------------

/**
 * How a todo repeats (FR-28, 29). `weekdays` are 0 (Sunday) to 6, for the weekdays kind; `every`
 * is the weeks, months, years or days between, by kind; `leadDays` how many days ahead each one
 * appears.
 */
export class RepeatRuleRecord extends Schema.Class<RepeatRuleRecord>("RepeatRuleRecord")({
  kind: RepeatKind,
  weekdays: Schema.Array(Schema.Int),
  every: Schema.Int,
  leadDays: Schema.Int,
}) {}

export class RepeatRecord extends Schema.Class<RepeatRecord>("RepeatRecord")({
  id: Schema.Int,
  kind: RepeatKind,
  weekdays: Schema.Array(Schema.Int),
  every: Schema.Int,
  leadDays: Schema.Int,
  /** The next occurrence's date; none for one that repeats after done, until it is done. */
  nextOn: Schema.optional(LocalDate),
  ended: Schema.Boolean,
}) {}

/** A new todo. A repeating one's date, or today, is its first occurrence's. */
export class NewTodoRecord extends Schema.Class<NewTodoRecord>("NewTodoRecord")({
  title: Schema.String,
  note: Schema.optional(Schema.String),
  listId: Schema.optional(Schema.Int),
  hold: TodoHold,
  holderId: Schema.optional(Schema.Int),
  assignedBy: Schema.optional(Schema.Int),
  dueOn: Schema.optional(LocalDate),
  expiresOn: Schema.optional(LocalDate),
  rewardCents: Schema.optional(Schema.Int),
  photos: Schema.Array(PhotoDraftRecord),
  repeat: Schema.optional(RepeatRuleRecord),
  /** The household's today, for the first occurrence of one with no date. */
  today: LocalDate,
}) {}

/** What an edit can change: who holds it and its reward change by their own operations. */
export class TodoEditRecord extends Schema.Class<TodoEditRecord>("TodoEditRecord")({
  title: Schema.String,
  note: Schema.optional(Schema.String),
  listId: Schema.optional(Schema.Int),
  dueOn: Schema.optional(LocalDate),
  expiresOn: Schema.optional(LocalDate),
  photos: Schema.Array(PhotoDraftRecord),
  /** For "this and later": the repeat's new rule. */
  repeat: Schema.optional(RepeatRuleRecord),
}) {}

/** A todo as it is now: its latest version. */
export class TodoRecord extends Schema.Class<TodoRecord>("TodoRecord")({
  id: Schema.Int,
  version: Schema.Int,
  title: Schema.String,
  note: Schema.optional(Schema.String),
  listId: Schema.optional(Schema.Int),
  hold: TodoHold,
  holderId: Schema.optional(Schema.Int),
  assignedBy: Schema.optional(Schema.Int),
  dueOn: Schema.optional(LocalDate),
  expiresOn: Schema.optional(LocalDate),
  rewardCents: Schema.optional(Schema.Int),
  state: TodoState,
  doneAt: Schema.optional(Schema.DateTimeUtc),
  doneBy: Schema.optional(Schema.Int),
  sentBackReason: Schema.optional(Schema.String),
  repeat: Schema.optional(RepeatRecord),
  occursOn: Schema.optional(LocalDate),
  photoIds: Schema.Array(Schema.Int),
  deleted: Schema.Boolean,
  /** Its reward was credited (FR-5: it can't be unchecked). */
  approved: Schema.Boolean,
  createdAt: Schema.DateTimeUtc,
  createdBy: Schema.optional(Schema.Int),
  updatedAt: Schema.DateTimeUtc,
  updatedBy: Schema.optional(Schema.Int),
}) {}

/** Which todos to read; every filter given must match. Deleted ones and templates never are. */
export class TodoQueryRecord extends Schema.Class<TodoQueryRecord>("TodoQueryRecord")({
  holderId: Schema.optional(Schema.Int),
  /** Up for grabs and not claimed. */
  unclaimed: Schema.optional(Schema.Boolean),
  listId: Schema.optional(Schema.Int),
  states: Schema.Array(TodoState),
}) {}

/** The change was made from a version that is no longer the latest (FR-8). */
export class StaleVersion extends Schema.TaggedError<StaleVersion>()("StaleVersion", {
  current: TodoRecord,
}) {}

/** Someone else claimed it first (FR-14). */
export class Taken extends Schema.TaggedError<Taken>()("Taken", {
  todoId: Schema.Int,
}) {}

/** Sending a todo back with a reason; after its expire-by date, with a new date or left to expire. */
export class SendBackRecord extends Schema.Class<SendBackRecord>("SendBackRecord")({
  reason: Schema.String,
  expiresOn: Schema.optional(LocalDate),
}) {}

export class AdvanceResult extends Schema.Class<AdvanceResult>("AdvanceResult")({
  created: Schema.Int,
  missed: Schema.Int,
}) {}

// Suggestions ----------------------------------------------------------------------------------

export class SuggestionDraftRecord extends Schema.Class<SuggestionDraftRecord>(
  "SuggestionDraftRecord",
)({
  title: Schema.String,
  note: Schema.optional(Schema.String),
  dueOn: Schema.optional(LocalDate),
  photos: Schema.Array(PhotoDraftRecord),
}) {}

export class SuggestionRecord extends Schema.Class<SuggestionRecord>("SuggestionRecord")({
  id: Schema.Int,
  /** Who it is for. */
  memberId: Schema.Int,
  title: Schema.String,
  note: Schema.optional(Schema.String),
  dueOn: Schema.optional(LocalDate),
  photoIds: Schema.Array(Schema.Int),
  createdAt: Schema.DateTimeUtc,
  createdBy: Schema.optional(Schema.Int),
}) {}

// Lists ----------------------------------------------------------------------------------------

export class ListDraftRecord extends Schema.Class<ListDraftRecord>("ListDraftRecord")({
  name: Schema.String,
  private: Schema.Boolean,
}) {}

export class ListRecord extends Schema.Class<ListRecord>("ListRecord")({
  id: Schema.Int,
  name: Schema.String,
  private: Schema.Boolean,
  archivedAt: Schema.optional(Schema.DateTimeUtc),
  /** Its todos not yet done (FR-37). */
  left: Schema.Int,
  createdAt: Schema.DateTimeUtc,
  createdBy: Schema.optional(Schema.Int),
}) {}

/** A list can be made private only while every todo on it is its creator's own (FR-40). */
export class NotAllOwn extends Schema.TaggedError<NotAllOwn>()("NotAllOwn", {
  listId: Schema.Int,
}) {}

// The ledger -----------------------------------------------------------------------------------

/** A payment or an adjustment: signed, positive raises the balance. */
export class EntryDraftRecord extends Schema.Class<EntryDraftRecord>("EntryDraftRecord")({
  memberId: Schema.Int,
  kind: Schema.Literals(["payment", "adjustment"]),
  amountCents: Schema.Int,
  note: Schema.String,
}) {}

export class EntryRecord extends Schema.Class<EntryRecord>("EntryRecord")({
  id: Schema.Int,
  memberId: Schema.Int,
  kind: EntryKind,
  amountCents: Schema.Int,
  /** For a reward, the todo it was for. */
  todoId: Schema.optional(Schema.Int),
  todoTitle: Schema.optional(Schema.String),
  note: Schema.optional(Schema.String),
  createdAt: Schema.DateTimeUtc,
  createdBy: Schema.optional(Schema.Int),
}) {}

export class BalanceRecord extends Schema.Class<BalanceRecord>("BalanceRecord")({
  memberId: Schema.Int,
  balanceCents: Schema.Int,
}) {}

// Services -------------------------------------------------------------------------------------

/**
 * Todos and their versions, repeats, suggestions and photos; migrates the todo schema. Todos on a
 * private list are read only by its owner (FR-38), a deleted todo can be restored for 30 days
 * (FR-6), and of two claims the first wins (FR-14). Every change from a version that is no longer
 * the latest fails with `StaleVersion` (FR-8).
 */
export class TodoAccessTodos extends ResourceAccess.Contract<
  TodoAccessTodos,
  {
    /** Migrates every todo table. */
    migrate(): Effect.Effect<void, TodoAccessError>;
    list(
      viewerId: number,
      query: TodoQueryRecord,
    ): Effect.Effect<ReadonlyArray<TodoRecord>, TodoAccessError>;
    /** Deleted ones too: the caller decides what a deleted todo means. */
    get(
      viewerId: number,
      todoId: number,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError>;
    /** A repeating todo adds its repeat, its hidden template and its first occurrence, returned. */
    add(actorId: number, todo: NewTodoRecord): Effect.Effect<TodoRecord, TodoAccessError>;
    update(
      actorId: number,
      todoId: number,
      seen: number,
      todo: TodoEditRecord,
      scope: "one" | "later",
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError | StaleVersion>;
    /**
     * Done, or waiting for approval. One that repeats after done gets its next date, counted from
     * `today` (FR-31).
     */
    checkOff(
      actorId: number,
      todoId: number,
      seen: number,
      waits: boolean,
      today: LocalDate,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError | StaleVersion>;
    /** Open again; left as it is once its reward is credited. */
    uncheck(
      actorId: number,
      todoId: number,
      seen: number,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError | StaleVersion>;
    /** With "later", the open occurrences from this one on go too, and the repeat ends. */
    remove(
      actorId: number,
      todoId: number,
      seen: number,
      scope: "one" | "later",
    ): Effect.Effect<boolean, TodoAccessError | StaleVersion>;
    /** Todos deleted since then that the viewer may read. */
    deleted(
      viewerId: number,
      since: DateTime.Utc,
    ): Effect.Effect<ReadonlyArray<TodoRecord>, TodoAccessError>;
    /** None when it isn't deleted, or was deleted over 30 days ago. */
    restore(
      actorId: number,
      todoId: number,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError>;
    /** To another member, as an assigned todo; a repeat's later ones go to them too. */
    reassign(
      actorId: number,
      todoId: number,
      seen: number,
      memberId: number,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError | StaleVersion>;
    /** Open again, with a new expire-by date (FR-12). */
    reoffer(
      actorId: number,
      todoId: number,
      expiresOn: LocalDate,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError>;
    claim(
      actorId: number,
      todoId: number,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError | Taken>;
    /** Up for grabs again. */
    release(
      actorId: number,
      todoId: number,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError>;
    /** Sets or removes the reward, on a repeat's later ones too. */
    reward(
      actorId: number,
      todoId: number,
      seen: number,
      amountCents: Option.Option<number>,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError | StaleVersion>;
    /** Every todo waiting for approval, oldest first. */
    waiting(): Effect.Effect<ReadonlyArray<TodoRecord>, TodoAccessError>;
    sendBack(
      actorId: number,
      todoId: number,
      seen: number,
      back: SendBackRecord,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError | StaleVersion>;
    /** Open and waiting todos due or expiring from `from` to `to`, never those on private lists. */
    dated(
      from: LocalDate,
      to: LocalDate,
    ): Effect.Effect<ReadonlyArray<TodoRecord>, TodoAccessError>;
    /** Creates each occurrence due to appear by `today`, and marks the ones they replace missed. */
    advance(today: LocalDate): Effect.Effect<AdvanceResult, TodoAccessError>;
    /** Those waiting for the member, and those the member suggested that still wait. */
    suggestions(memberId: number): Effect.Effect<ReadonlyArray<SuggestionRecord>, TodoAccessError>;
    suggest(
      actorId: number,
      memberId: number,
      draft: SuggestionDraftRecord,
    ): Effect.Effect<SuggestionRecord, TodoAccessError>;
    /** The actor's own todo from a suggestion for them, which is deleted, in one transaction. */
    accept(
      actorId: number,
      suggestionId: number,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError>;
    /** Deletes a suggestion for or from the actor: dismissed or withdrawn. */
    closeSuggestion(actorId: number, suggestionId: number): Effect.Effect<boolean, TodoAccessError>;
    /** A photo of a todo or suggestion the viewer may read: none on another's private list. */
    photo(
      viewerId: number,
      photoId: number,
    ): Effect.Effect<Option.Option<PhotoRecord>, TodoAccessError>;
    /**
     * A member leaves (FR-45, 46): their assigned and claimed open todos go up for grabs; their own
     * open todos, their private lists and the todos on them, and suggestions for or from them go.
     */
    removeMember(actorId: number, memberId: number): Effect.Effect<void, TodoAccessError>;
  }
>()("@h4hkit/skippy-todo-access-contract/todo-access/todos") {}

/** Shared and private lists. A private list is read only by its owner (FR-38). */
export class TodoAccessLists extends ResourceAccess.Contract<
  TodoAccessLists,
  {
    /** The shared lists and the viewer's private ones, by name. */
    list(viewerId: number): Effect.Effect<ReadonlyArray<ListRecord>, TodoAccessError>;
    get(
      viewerId: number,
      listId: number,
    ): Effect.Effect<Option.Option<ListRecord>, TodoAccessError>;
    add(actorId: number, draft: ListDraftRecord): Effect.Effect<ListRecord, TodoAccessError>;
    /** Made private only while every todo on it is the creator's own, checked as it changes. */
    update(
      actorId: number,
      listId: number,
      draft: ListDraftRecord,
    ): Effect.Effect<Option.Option<ListRecord>, TodoAccessError | NotAllOwn>;
    archive(
      actorId: number,
      listId: number,
    ): Effect.Effect<Option.Option<ListRecord>, TodoAccessError>;
    unarchive(
      actorId: number,
      listId: number,
    ): Effect.Effect<Option.Option<ListRecord>, TodoAccessError>;
    /** Its todos stay, on no list, or are deleted with it. */
    remove(
      actorId: number,
      listId: number,
      todos: "keep" | "remove",
    ): Effect.Effect<boolean, TodoAccessError>;
  }
>()("@h4hkit/skippy-todo-access-contract/todo-access/lists") {}

/** The balance ledger: entries are only ever added (FR-25). */
export class TodoAccessLedger extends ResourceAccess.Contract<
  TodoAccessLedger,
  {
    /** Done, and its reward credited, in one transaction: each todo is credited once (FR-18). */
    approve(
      actorId: number,
      todoId: number,
      seen: number,
    ): Effect.Effect<Option.Option<TodoRecord>, TodoAccessError | StaleVersion>;
    /** A payment or an adjustment. */
    record(actorId: number, entry: EntryDraftRecord): Effect.Effect<EntryRecord, TodoAccessError>;
    /** Each member's balance; zero for one with no entries. */
    balances(
      memberIds: ReadonlyArray<number>,
    ): Effect.Effect<ReadonlyArray<BalanceRecord>, TodoAccessError>;
    /** A member's entries, newest first. */
    entries(memberId: number): Effect.Effect<ReadonlyArray<EntryRecord>, TodoAccessError>;
  }
>()("@h4hkit/skippy-todo-access-contract/todo-access/ledger") {}
