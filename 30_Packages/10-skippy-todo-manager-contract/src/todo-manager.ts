import { Manager } from "@h4hkit/service-ifx";
import { type Effect, type Option, Schema } from "effect";

/** A calendar day, `YYYY-MM-DD`, in the household's own time. */
export const LocalDate = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/));
export type LocalDate = typeof LocalDate.Type;

/** An amount of money, in cents. */
export const Money = Schema.Int;
export type Money = typeof Money.Type;

const Title = Schema.String.check(Schema.isMaxLength(200));
const Text = Schema.String.check(Schema.isMaxLength(2000));

/** Why a change was refused: not allowed for this member, or not valid. `message` is fit to show. */
const Refusal = Schema.Literals(["forbidden", "invalid"]);

// Todos ------------------------------------------------------------------------------------------

/** The member's own, assigned by a manager, or up for grabs (claimed once it has a holder). */
export const TodoHold = Schema.Literals(["own", "assigned", "open"]);
export type TodoHold = typeof TodoHold.Type;

/** Open, waiting for approval, done, or missed (a repeat's, replaced by the next). */
export const TodoState = Schema.Literals(["open", "waiting", "done", "missed"]);
export type TodoState = typeof TodoState.Type;

/**
 * How a todo repeats (FR-28): on chosen weekdays (0 for Sunday to 6), every few weeks, monthly,
 * yearly, or a number of days after it was last done. `every` is the weeks, months, years or days
 * between; `leadDays` how many days ahead each one appears, from 0 up to the time between (FR-29).
 */
export class RepeatRule extends Schema.Class<RepeatRule>("RepeatRule")({
  kind: Schema.Literals(["weekdays", "weeks", "monthly", "yearly", "after_done"]),
  weekdays: Schema.Array(Schema.Int),
  every: Schema.Int,
  leadDays: Schema.Int,
}) {}

export class Repeat extends Schema.Class<Repeat>("Repeat")({
  kind: RepeatRule.fields.kind,
  weekdays: Schema.Array(Schema.Int),
  every: Schema.Int,
  leadDays: Schema.Int,
  nextOn: Schema.optional(LocalDate),
}) {}

/** "This one", or "this and all later" ones of a repeat (FR-32). */
export const RepeatScope = Schema.Literals(["one", "later"]);
export type RepeatScope = typeof RepeatScope.Type;

/** A photo being uploaded: an image, at most 10 MB. */
export class PhotoUpload extends Schema.Class<PhotoUpload>("PhotoUpload")({
  contentType: Schema.String,
  bytes: Schema.Uint8Array,
}) {}

/** One of a todo's photos: one it has (`photoId`), or a new upload. */
export class PhotoDraft extends Schema.Class<PhotoDraft>("PhotoDraft")({
  photoId: Schema.optional(Schema.Int),
  upload: Schema.optional(PhotoUpload),
}) {}

export class Photo extends Schema.Class<Photo>("Photo")({
  contentType: Schema.String,
  bytes: Schema.Uint8Array,
}) {}

/** What a todo is to be: a title, and optionally the rest (FR-1). At most one of the two dates. */
export class TodoDraft extends Schema.Class<TodoDraft>("TodoDraft")({
  title: Title,
  note: Schema.optional(Text),
  listId: Schema.optional(Schema.Int),
  dueOn: Schema.optional(LocalDate),
  expiresOn: Schema.optional(LocalDate),
  /** Only a manager's assigned or up-for-grabs todo has one (FR-13, 17). */
  reward: Schema.optional(Money),
  photos: Schema.Array(PhotoDraft),
  repeat: Schema.optional(RepeatRule),
}) {}

export class Todo extends Schema.Class<Todo>("Todo")({
  id: Schema.Int,
  /** The version the member saw: every change carries it back (FR-8). */
  version: Schema.Int,
  title: Schema.String,
  note: Schema.optional(Schema.String),
  listId: Schema.optional(Schema.Int),
  hold: TodoHold,
  holderId: Schema.optional(Schema.Int),
  assignedBy: Schema.optional(Schema.Int),
  /** Who made it: for up for grabs, who posted it. */
  createdBy: Schema.optional(Schema.Int),
  dueOn: Schema.optional(LocalDate),
  expiresOn: Schema.optional(LocalDate),
  reward: Schema.optional(Money),
  state: TodoState,
  /** Open after its due date (FR-2). */
  overdue: Schema.Boolean,
  /** Open after its expire-by date: it can't be checked off (FR-12). */
  expired: Schema.Boolean,
  /** Its reward was credited, so it can't be unchecked (FR-5). */
  approved: Schema.Boolean,
  doneAt: Schema.optional(Schema.DateTimeUtc),
  doneBy: Schema.optional(Schema.Int),
  sentBackReason: Schema.optional(Schema.String),
  repeat: Schema.optional(Repeat),
  occursOn: Schema.optional(LocalDate),
  photoIds: Schema.Array(Schema.Int),
  /** When it was deleted, for those that can be restored. */
  deletedAt: Schema.optional(Schema.DateTimeUtc),
  createdAt: Schema.DateTimeUtc,
}) {}

/** Whose todos, open or done. Another member's by `memberId` (FR-3); the actor's by default. */
export class TodoQuery extends Schema.Class<TodoQuery>("TodoQuery")({
  memberId: Schema.optional(Schema.Int),
  done: Schema.Boolean,
}) {}

export class TodoBoard extends Schema.Class<TodoBoard>("TodoBoard")({
  /** The member's own, assigned and claimed todos (FR-2), or their done and missed ones (FR-5, 30). */
  todos: Schema.Array(Todo),
  /** Up for grabs, not yet claimed (FR-13). */
  upForGrabs: Schema.Array(Todo),
  /** Past their expire-by date: a manager's to offer again (FR-12); a member sees their own. */
  expired: Schema.Array(Todo),
}) {}

/** A todo on the shared calendar, on its due or expire-by date (FR-43). */
export class DatedTodo extends Schema.Class<DatedTodo>("DatedTodo")({
  id: Schema.Int,
  title: Schema.String,
  date: LocalDate,
  dateKind: Schema.Literals(["due", "expires"]),
  holderId: Schema.optional(Schema.Int),
  /** Up for grabs and not claimed: shown as open. */
  upForGrabs: Schema.Boolean,
  state: TodoState,
}) {}

export class TodoNotFound extends Schema.TaggedError<TodoNotFound>()("TodoNotFound", {
  id: Schema.Int,
  message: Schema.String,
}) {}

export class TodoRejected extends Schema.TaggedError<TodoRejected>()("TodoRejected", {
  reason: Refusal,
  message: Schema.String,
}) {}

/** Someone changed it since the member saw it: here it is as it is now (FR-8). */
export class TodoChanged extends Schema.TaggedError<TodoChanged>()("TodoChanged", {
  current: Todo,
  message: Schema.String,
}) {}

/** Someone else claimed it first (FR-14). */
export class AlreadyClaimed extends Schema.TaggedError<AlreadyClaimed>()("AlreadyClaimed", {
  message: Schema.String,
}) {}

// Suggestions ------------------------------------------------------------------------------------

export class SuggestionDraft extends Schema.Class<SuggestionDraft>("SuggestionDraft")({
  title: Title,
  note: Schema.optional(Text),
  dueOn: Schema.optional(LocalDate),
  photos: Schema.Array(PhotoDraft),
}) {}

export class Suggestion extends Schema.Class<Suggestion>("Suggestion")({
  id: Schema.Int,
  /** Who it is for. */
  memberId: Schema.Int,
  title: Schema.String,
  note: Schema.optional(Schema.String),
  dueOn: Schema.optional(LocalDate),
  photoIds: Schema.Array(Schema.Int),
  suggestedBy: Schema.optional(Schema.Int),
  suggestedAt: Schema.DateTimeUtc,
}) {}

export class Suggestions extends Schema.Class<Suggestions>("Suggestions")({
  /** Waiting for the actor, apart from their todos (FR-33). */
  forMe: Schema.Array(Suggestion),
  /** The actor's, still waiting; a dismissed one is simply gone (FR-35). */
  sent: Schema.Array(Suggestion),
}) {}

export class SuggestionNotFound extends Schema.TaggedError<SuggestionNotFound>()(
  "SuggestionNotFound",
  { message: Schema.String },
) {}

export class SuggestionRejected extends Schema.TaggedError<SuggestionRejected>()(
  "SuggestionRejected",
  { reason: Refusal, message: Schema.String },
) {}

/** A member's todos: own, assigned, up for grabs and repeating, suggestions, and the calendar's. */
export class TodoManagerTodos extends Manager.Contract<
  TodoManagerTodos,
  {
    list(actorId: number, query: TodoQuery): Effect.Effect<TodoBoard>;
    get(actorId: number, todoId: number): Effect.Effect<Todo, TodoNotFound>;
    /** The actor's own todo, optionally repeating. */
    add(actorId: number, draft: TodoDraft): Effect.Effect<Todo, TodoRejected>;
    /** A manager's, onto a member's todos (FR-9). */
    assign(actorId: number, memberId: number, draft: TodoDraft): Effect.Effect<Todo, TodoRejected>;
    /** Up for grabs (FR-13). */
    post(actorId: number, draft: TodoDraft): Effect.Effect<Todo, TodoRejected>;
    update(
      actorId: number,
      todoId: number,
      seen: number,
      draft: TodoDraft,
      scope: RepeatScope,
    ): Effect.Effect<Todo, TodoNotFound | TodoRejected | TodoChanged>;
    /** Done, or waiting for approval when it has a reward and the actor isn't a manager. */
    checkOff(
      actorId: number,
      todoId: number,
      seen: number,
    ): Effect.Effect<Todo, TodoNotFound | TodoRejected | TodoChanged>;
    uncheck(
      actorId: number,
      todoId: number,
      seen: number,
    ): Effect.Effect<Todo, TodoNotFound | TodoRejected | TodoChanged>;
    remove(
      actorId: number,
      todoId: number,
      seen: number,
      scope: RepeatScope,
    ): Effect.Effect<void, TodoNotFound | TodoRejected | TodoChanged>;
    /** What the actor could restore: deleted within 30 days (FR-6). */
    deleted(actorId: number): Effect.Effect<ReadonlyArray<Todo>>;
    restore(actorId: number, todoId: number): Effect.Effect<Todo, TodoNotFound | TodoRejected>;
    reassign(
      actorId: number,
      todoId: number,
      seen: number,
      memberId: number,
    ): Effect.Effect<Todo, TodoNotFound | TodoRejected | TodoChanged>;
    /** An expired todo, offered again with a new expire-by date (FR-12). */
    reoffer(
      actorId: number,
      todoId: number,
      expiresOn: LocalDate,
    ): Effect.Effect<Todo, TodoNotFound | TodoRejected>;
    claim(actorId: number, todoId: number): Effect.Effect<Todo, TodoNotFound | AlreadyClaimed>;
    release(actorId: number, todoId: number): Effect.Effect<Todo, TodoNotFound | TodoRejected>;
    /** Open todos due or expiring in the range, never those on private lists (FR-43). */
    calendar(
      actorId: number,
      from: LocalDate,
      to: LocalDate,
    ): Effect.Effect<ReadonlyArray<DatedTodo>>;
    suggestions(actorId: number): Effect.Effect<Suggestions>;
    suggest(
      actorId: number,
      memberId: number,
      draft: SuggestionDraft,
    ): Effect.Effect<Suggestion, SuggestionRejected>;
    /** It becomes the actor's own todo (FR-34). */
    accept(actorId: number, suggestionId: number): Effect.Effect<Todo, SuggestionNotFound>;
    dismiss(actorId: number, suggestionId: number): Effect.Effect<void, SuggestionNotFound>;
    withdraw(actorId: number, suggestionId: number): Effect.Effect<void, SuggestionNotFound>;
    /** A photo of a todo or suggestion the actor may see. */
    photo(actorId: number, photoId: number): Effect.Effect<Option.Option<Photo>>;
  }
>()("@h4hkit/skippy-todo-manager-contract/todo-manager/todos") {}

// Lists ------------------------------------------------------------------------------------------

export class ListDraft extends Schema.Class<ListDraft>("ListDraft")({
  name: Title,
  private: Schema.Boolean,
}) {}

export class TodoList extends Schema.Class<TodoList>("TodoList")({
  id: Schema.Int,
  name: Schema.String,
  private: Schema.Boolean,
  archived: Schema.Boolean,
  /** How many of its todos are left (FR-37). */
  left: Schema.Int,
  createdBy: Schema.optional(Schema.Int),
}) {}

export class TodoListDetail extends Schema.Class<TodoListDetail>("TodoListDetail")({
  list: TodoList,
  /** All its todos, whoever they belong to: open first, then done. */
  todos: Schema.Array(Todo),
}) {}

export class ListNotFound extends Schema.TaggedError<ListNotFound>()("ListNotFound", {
  id: Schema.Int,
  message: Schema.String,
}) {}

export class ListRejected extends Schema.TaggedError<ListRejected>()("ListRejected", {
  reason: Refusal,
  message: Schema.String,
}) {}

/** Shared and private lists (FR-36–42). */
export class TodoManagerLists extends Manager.Contract<
  TodoManagerLists,
  {
    /** The shared lists and the actor's private ones, with how many todos are left. */
    list(actorId: number): Effect.Effect<ReadonlyArray<TodoList>>;
    get(actorId: number, listId: number): Effect.Effect<TodoListDetail, ListNotFound>;
    add(actorId: number, draft: ListDraft): Effect.Effect<TodoList, ListRejected>;
    /** Rename, or make private while every todo on it is the creator's own (FR-40). */
    update(
      actorId: number,
      listId: number,
      draft: ListDraft,
    ): Effect.Effect<TodoList, ListNotFound | ListRejected>;
    archive(actorId: number, listId: number): Effect.Effect<TodoList, ListNotFound | ListRejected>;
    unarchive(
      actorId: number,
      listId: number,
    ): Effect.Effect<TodoList, ListNotFound | ListRejected>;
    /** Its todos stay, on no list, unless the owner of a private list deletes them too (FR-41). */
    remove(
      actorId: number,
      listId: number,
      todos: "keep" | "remove",
    ): Effect.Effect<void, ListNotFound | ListRejected>;
  }
>()("@h4hkit/skippy-todo-manager-contract/todo-manager/lists") {}

// Rewards ----------------------------------------------------------------------------------------

/** Sending back with a reason; after the expire-by date, a new date or `letExpire` (FR-20). */
export class SendBack extends Schema.Class<SendBack>("SendBack")({
  reason: Text,
  expiresOn: Schema.optional(LocalDate),
  letExpire: Schema.Boolean,
}) {}

export class Balance extends Schema.Class<Balance>("Balance")({
  memberId: Schema.Int,
  /** What they are owed; below zero when paid ahead. */
  balance: Money,
}) {}

export class LedgerEntry extends Schema.Class<LedgerEntry>("LedgerEntry")({
  id: Schema.Int,
  memberId: Schema.Int,
  kind: Schema.Literals(["reward", "payment", "adjustment"]),
  /** Signed: what it did to the balance. */
  amount: Money,
  todoId: Schema.optional(Schema.Int),
  todoTitle: Schema.optional(Schema.String),
  note: Schema.optional(Schema.String),
  at: Schema.DateTimeUtc,
  by: Schema.optional(Schema.Int),
}) {}

export class RewardRejected extends Schema.TaggedError<RewardRejected>()("RewardRejected", {
  reason: Refusal,
  message: Schema.String,
}) {}

/** Rewards, approval and balances (FR-17–26). Managers only, but for a member's own balance. */
export class TodoManagerRewards extends Manager.Contract<
  TodoManagerRewards,
  {
    /** Sets, changes or removes a reward until approval (FR-17). */
    reward(
      actorId: number,
      todoId: number,
      seen: number,
      amount: Option.Option<Money>,
    ): Effect.Effect<Todo, TodoNotFound | TodoRejected | TodoChanged>;
    /** Everything waiting for approval, in one place (FR-18). */
    waiting(actorId: number): Effect.Effect<ReadonlyArray<Todo>, RewardRejected>;
    approve(
      actorId: number,
      todoId: number,
      seen: number,
    ): Effect.Effect<Todo, TodoNotFound | RewardRejected | TodoChanged>;
    sendBack(
      actorId: number,
      todoId: number,
      seen: number,
      back: SendBack,
    ): Effect.Effect<Todo, TodoNotFound | RewardRejected | TodoChanged>;
    /** A manager gets everyone's; a member their own (FR-26). */
    balances(actorId: number): Effect.Effect<ReadonlyArray<Balance>>;
    entries(
      actorId: number,
      memberId: number,
    ): Effect.Effect<ReadonlyArray<LedgerEntry>, RewardRejected>;
    pay(
      actorId: number,
      memberId: number,
      amount: Money,
      note: string,
    ): Effect.Effect<LedgerEntry, RewardRejected>;
    /** Up or down (FR-24). */
    adjust(
      actorId: number,
      memberId: number,
      amount: Money,
      note: string,
    ): Effect.Effect<LedgerEntry, RewardRejected>;
  }
>()("@h4hkit/skippy-todo-manager-contract/todo-manager/rewards") {}

// Repeats ----------------------------------------------------------------------------------------

export class RepeatsAdvanced extends Schema.Class<RepeatsAdvanced>("RepeatsAdvanced")({
  created: Schema.Int,
  missed: Schema.Int,
}) {}

/** The repeats couldn't be advanced. `cause` is for logs and traces only. */
export class RepeatsFailed extends Schema.TaggedError<RepeatsFailed>()("RepeatsFailed", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

/** Run by the worker's timer: creates each recurring occurrence that is due to appear (FR-27–31). */
export class TodoManagerRepeats extends Manager.Contract<
  TodoManagerRepeats,
  {
    /** Safe to repeat. */
    advance(): Effect.Effect<RepeatsAdvanced, RepeatsFailed>;
  }
>()("@h4hkit/skippy-todo-manager-contract/todo-manager/repeats") {}
