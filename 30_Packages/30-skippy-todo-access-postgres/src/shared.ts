/**
 * What the todo module's services share: errors, mapping, and the store of todos' versions and
 * photos. Private to the package.
 */
import {
  type PhotoDraftRecord,
  type PhotoUploadRecord,
  RepeatRecord,
  StaleVersion,
  Taken,
  NotAllOwn,
  TodoAccessError,
  type TodoHold,
  TodoRecord,
  type TodoState,
} from "@h4hkit/skippy-todo-access-contract";
import { StoredObject, type StorageUtility } from "@h4hkit/skippy-storage-utility-contract";
import { and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { DateTime, Effect, Option, Schedule } from "effect";
import { fromBits } from "./dates";
import { photos, repeats, todoPhotos, todos } from "./schema";

export type Database = EffectPgDatabase;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Query = Database | Transaction;
export type Storage = StorageUtility["Service"];

type Known = TodoAccessError | StaleVersion | Taken | NotAllOwn;
const isKnown = (error: unknown): error is Known =>
  error instanceof TodoAccessError ||
  error instanceof StaleVersion ||
  error instanceof Taken ||
  error instanceof NotAllOwn;

/** Turns whatever failed below into a `TodoAccessError`, keeping its reason; ours pass through. */
export const failing =
  (message: string) =>
  <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, Extract<E, Known> | TodoAccessError, R> =>
    Effect.mapError(effect, (error) =>
      isKnown(error)
        ? (error as Extract<E, Known>)
        : new TodoAccessError({ message: `${message} ${reasonOf(error)}`.trim(), cause: error }),
    );

const reasonOf = (error: unknown) =>
  error && typeof error === "object" && "message" in error && typeof error.message === "string"
    ? `(${error.message})`
    : "";

/**
 * A unique key was broken: two changes from the same version, or an occurrence made twice. The
 * driver's error sits somewhere below Drizzle's, inside an Effect `Cause`.
 */
export const isConflict = (error: unknown): boolean => {
  const seen = new Set<unknown>();
  const search = (value: unknown, depth: number): boolean => {
    if (depth > 10 || value === null || typeof value !== "object" || seen.has(value)) return false;
    seen.add(value);
    const record = value as Record<string, unknown>;
    if (record["code"] === "23505" || record["_tag"] === "UniqueViolation") return true;
    return ["cause", "reason", "error", "reasons"].some((key) => {
      const next = record[key];
      return Array.isArray(next)
        ? next.some((each) => search(each, depth + 1))
        : search(next, depth + 1);
    });
  };
  return search(error, 0);
};
export const retryConflicts = Schedule.recurs(3);

/** Text with surrounding blanks trimmed; null when empty. */
export const tidy = (text: string | undefined | null): string | null => {
  const result = text?.trim();
  return result ? result : null;
};

export const fromDate = DateTime.fromDateUnsafe;
export const now = Effect.map(DateTime.now, DateTime.toDateUtc);
export const optional = <K extends string, A>(key: K, value: A | null | undefined) =>
  (value === null || value === undefined ? {} : { [key]: value }) as { [P in K]?: A };

/** How long a deleted todo can be restored (FR-6). */
export const restoreDays = 30;

// The lookups, as seeded ------------------------------------------------------------------------

export const holdIds = { own: 1, assigned: 2, open: 3 } as const satisfies Record<TodoHold, number>;
export const stateIds = { open: 1, waiting: 2, done: 3, missed: 4 } as const satisfies Record<
  TodoState,
  number
>;
export const kindIds = {
  weekdays: 1,
  weeks: 2,
  monthly: 3,
  yearly: 4,
  after_done: 5,
} as const;
export const entryKindIds = { reward: 1, payment: 2, adjustment: 3 } as const;

const codeOf = <K extends string>(ids: Record<K, number>, id: number, fallback: K): K =>
  (Object.keys(ids) as Array<K>).find((key) => ids[key] === id) ?? fallback;
export const holdOf = (id: number) => codeOf(holdIds, id, "own");
export const stateOf = (id: number) => codeOf(stateIds, id, "open");
export const kindOf = (id: number) => codeOf(kindIds, id, "weeks");
export const entryKindOf = (id: number) => codeOf(entryKindIds, id, "adjustment");

// Versions ---------------------------------------------------------------------------------------

export type TodoRow = typeof todos.$inferSelect;
export type RepeatRow = typeof repeats.$inferSelect;

/** One stored version, with its photos, its repeat, and whether its reward was credited. */
export interface Version {
  readonly row: TodoRow;
  readonly photoIds: ReadonlyArray<number>;
  readonly repeat: RepeatRow | undefined;
  readonly approved: boolean;
}

/** What a new version can change. */
export interface Fields {
  readonly title: string;
  readonly note: string | null;
  readonly listId: number | null;
  readonly holdId: number;
  readonly holderId: number | null;
  readonly assignedBy: number | null;
  readonly dueOn: string | null;
  readonly expiresOn: string | null;
  readonly rewardCents: number | null;
  readonly stateId: number;
  readonly doneAt: Date | null;
  readonly doneBy: number | null;
  readonly sentBackReason: string | null;
  readonly repeatId: number | null;
  readonly occursOn: string | null;
  readonly deleted: boolean;
  readonly photoIds: ReadonlyArray<number>;
}

export const fieldsOf = (version: Version): Fields => ({
  title: version.row.title,
  note: version.row.note,
  listId: version.row.listId,
  holdId: version.row.holdId,
  holderId: version.row.holderId,
  assignedBy: version.row.assignedBy,
  dueOn: version.row.dueOn,
  expiresOn: version.row.expiresOn,
  rewardCents: version.row.rewardCents,
  stateId: version.row.stateId,
  doneAt: version.row.doneAt,
  doneBy: version.row.doneBy,
  sentBackReason: version.row.sentBackReason,
  repeatId: version.row.repeatId,
  occursOn: version.row.occursOn,
  deleted: version.row.deleted,
  photoIds: version.photoIds,
});

const same = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;

export const unchanged = (current: Version, fields: Fields) => {
  const before = fieldsOf(current);
  return (Object.keys(fields) as Array<keyof Fields>).every((key) =>
    key === "photoIds"
      ? before.photoIds.join() === fields.photoIds.join()
      : same(before[key], fields[key]),
  );
};

/** A repeat's template: a version with a repeat but no date of its own. */
export const isTemplate = (row: TodoRow) => row.repeatId !== null && row.occursOn === null;

export const toRepeat = (row: RepeatRow) =>
  new RepeatRecord({
    id: row.id,
    kind: kindOf(row.kindId),
    weekdays: fromBits(row.weekdays),
    every: row.every,
    leadDays: row.leadDays,
    ...optional("nextOn", row.nextOn),
    ended: row.ended,
  });

export const toTodo = (version: Version): TodoRecord => {
  const { row } = version;
  return new TodoRecord({
    id: row.rootTodoId,
    version: row.version,
    title: row.title,
    ...optional("note", row.note),
    ...optional("listId", row.listId),
    hold: holdOf(row.holdId),
    ...optional("holderId", row.holderId),
    ...optional("assignedBy", row.assignedBy),
    ...optional("dueOn", row.dueOn),
    ...optional("expiresOn", row.expiresOn),
    ...optional("rewardCents", row.rewardCents),
    state: stateOf(row.stateId),
    ...optional("doneAt", row.doneAt && fromDate(row.doneAt)),
    ...optional("doneBy", row.doneBy),
    ...optional("sentBackReason", row.sentBackReason),
    ...optional("repeat", version.repeat && toRepeat(version.repeat)),
    ...optional("occursOn", row.occursOn),
    photoIds: [...version.photoIds],
    deleted: row.deleted,
    approved: version.approved,
    createdAt: fromDate(row.createdAt),
    ...optional("createdBy", row.createdBy),
    updatedAt: fromDate(row.updatedAt),
    ...optional("updatedBy", row.updatedBy),
  });
};

// Conditions on the latest versions --------------------------------------------------------------

/** The latest version of each todo: the one no version follows. */
export const latestOnly = sql`not exists (select 1 from "todo"."todos" as "next" where "next"."previous_id" = ${todos.id})`;

/** Not on a private list, or on one of the viewer's own (FR-38). */
export const visibleTo = (viewerId: number) =>
  sql`(${todos.listId} is null or exists (select 1 from "todo"."lists" as "l" where "l"."id" = ${todos.listId} and (not "l"."private" or "l"."created_by" = ${viewerId})))`;

/** Not on a private list at all: the calendar never shows those (FR-43). */
export const onNoPrivateList = sql`(${todos.listId} is null or exists (select 1 from "todo"."lists" as "l" where "l"."id" = ${todos.listId} and not "l"."private"))`;

/** A todo, not a repeat's hidden template. */
export const notTemplate = sql`not (${todos.repeatId} is not null and ${todos.occursOn} is null)`;

/** The template of a repeat. */
export const templateOf = (repeatId: number) =>
  and(eq(todos.repeatId, repeatId), sql`${todos.occursOn} is null`);

const approvedOf = sql<boolean>`exists (select 1 from "todo"."ledger_entries" as "le" join "todo"."todos" as "v" on "v"."id" = "le"."todo_id" where "v"."root_todo_id" = "todos"."root_todo_id")`;

/**
 * The module's storage, shared by its services: the database, the photos, and the todos'
 * versions.
 */
export class TodoStore {
  constructor(readonly db: Database) {}

  /** The latest version of each todo matching `where`. */
  latest(q: Query, ...where: Array<SQL | undefined>) {
    return Effect.gen({ self: this }, function* () {
      const rows = yield* (q as Database)
        .select({ row: todos, approved: approvedOf })
        .from(todos)
        .where(and(latestOnly, ...where))
        .orderBy(asc(todos.rootTodoId));
      return yield* this.complete(q, rows);
    });
  }

  /** The latest version of one todo. */
  one(q: Query, todoId: number, ...where: Array<SQL | undefined>) {
    return Effect.map(this.latest(q, eq(todos.rootTodoId, todoId), ...where), (found) => found[0]);
  }

  private complete(
    q: Query,
    rows: ReadonlyArray<{ readonly row: TodoRow; readonly approved: boolean }>,
  ) {
    return Effect.gen(function* () {
      if (rows.length === 0) return [] as Array<Version>;
      const pictures = yield* (q as Database)
        .select()
        .from(todoPhotos)
        .where(
          inArray(
            todoPhotos.versionId,
            rows.map(({ row }) => row.id),
          ),
        )
        .orderBy(asc(todoPhotos.position));
      const repeatIds = [
        ...new Set(rows.flatMap(({ row }) => (row.repeatId ? [row.repeatId] : []))),
      ];
      const rules =
        repeatIds.length === 0
          ? []
          : yield* (q as Database).select().from(repeats).where(inArray(repeats.id, repeatIds));
      return rows.map(({ row, approved }): Version => ({
        row,
        approved: Boolean(approved),
        photoIds: pictures.filter((each) => each.versionId === row.id).map((each) => each.photoId),
        repeat: rules.find((rule) => rule.id === row.repeatId),
      }));
    });
  }

  /** Version 1 of a new todo; its id is reserved first, and is also its root's. */
  insertRoot(tx: Transaction, fields: Fields, actorId: number | null, at: Date) {
    return Effect.gen({ self: this }, function* () {
      const [reserved] = yield* tx.execute<{ id: string | number }>(
        sql`select nextval(pg_get_serial_sequence('todo.todos', 'id')) as id`,
        "objects",
      );
      const id = Number(reserved?.id);
      const { photoIds, ...columns } = fields;
      const [row] = yield* tx
        .insert(todos)
        .values({
          ...columns,
          id,
          rootTodoId: id,
          version: 1,
          previousId: null,
          createdAt: at,
          createdBy: actorId,
          updatedAt: at,
          updatedBy: actorId,
        })
        .returning();
      if (!row) return yield* new TodoAccessError({ message: "The todo was not stored." });
      yield* this.picture(tx, row.id, photoIds);
      return yield* this.stored(tx, row.rootTodoId);
    });
  }

  /** A version after `current` with `fields`, made by `actorId`. */
  append(tx: Transaction, current: Version, fields: Fields, actorId: number | null, at: Date) {
    return Effect.gen({ self: this }, function* () {
      const { id: _id, ...kept } = current.row;
      const { photoIds, ...columns } = fields;
      const [row] = yield* tx
        .insert(todos)
        .values({
          ...kept,
          ...columns,
          version: current.row.version + 1,
          previousId: current.row.id,
          updatedAt: at,
          updatedBy: actorId,
        })
        .returning();
      if (!row) return yield* new TodoAccessError({ message: "The todo was not stored." });
      yield* this.picture(tx, row.id, photoIds);
      return yield* this.stored(tx, row.rootTodoId);
    });
  }

  /** Appends a version unless nothing would change; the latest either way. */
  appendIfChanged(
    tx: Transaction,
    current: Version,
    fields: Fields,
    actorId: number | null,
    at: Date,
  ) {
    return unchanged(current, fields)
      ? Effect.succeed(current)
      : this.append(tx, current, fields, actorId, at);
  }

  private stored(q: Query, todoId: number) {
    return Effect.gen({ self: this }, function* () {
      const found = yield* this.one(q, todoId);
      if (!found) return yield* new TodoAccessError({ message: "The todo was not stored." });
      return found;
    });
  }

  private picture(tx: Transaction, versionId: number, photoIds: ReadonlyArray<number>) {
    return photoIds.length === 0
      ? Effect.void
      : Effect.asVoid(
          tx
            .insert(todoPhotos)
            .values(photoIds.map((photoId, position) => ({ versionId, position, photoId }))),
        );
  }

  /**
   * Appends a version after a todo's latest, as `decide` says, or leaves it when it says nothing
   * (or nothing would change). None when there is no such todo, or it is deleted and `deleted`
   * isn't allowed. A change from a version other than `seen` fails with `StaleVersion` (FR-8). Two
   * changes from the same version can't both land (`previous_id` is unique): the second is retried
   * from the new latest, where it fails as stale, or `decide` sees the first's result.
   */
  change<E>(
    todoId: number,
    actorId: number | null,
    seen: number | undefined,
    decide: (current: Version, tx: Transaction, at: Date) => Effect.Effect<Fields | undefined, E>,
    options: {
      readonly deleted?: boolean;
      readonly after?: (next: Version, tx: Transaction, at: Date) => Effect.Effect<unknown, E>;
    } = {},
  ) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const current = yield* this.one(tx, todoId, notTemplate);
          if (!current || (current.row.deleted && !options.deleted)) return Option.none();
          if (seen !== undefined && current.row.version !== seen) {
            return yield* new StaleVersion({ current: toTodo(current) });
          }
          const fields = yield* decide(current, tx, at);
          if (!fields || unchanged(current, fields)) return Option.some(current);
          const next = yield* this.append(tx, current, fields, actorId, at);
          if (options.after) yield* options.after(next, tx, at);
          return Option.some(next);
        }),
      );
    }).pipe(Effect.retry({ schedule: retryConflicts, while: isConflict }));
  }

  /** `change`, for a change that doesn't depend on the version the member saw. */
  changeAny<E>(
    todoId: number,
    actorId: number | null,
    decide: (current: Version, tx: Transaction, at: Date) => Effect.Effect<Fields | undefined, E>,
    options: Parameters<TodoStore["change"]>[4] = {},
  ) {
    return this.change(todoId, actorId, undefined, decide, options as never).pipe(
      Effect.catchIf(
        (error): error is StaleVersion => error instanceof StaleVersion,
        (error) => Effect.die(error),
      ),
    );
  }

  /** Puts an uploaded photo in the bucket and records it; its id. */
  upload(storage: Storage, upload: PhotoUploadRecord, actorId: number) {
    return Effect.gen({ self: this }, function* () {
      const key = `todo/photos/${crypto.randomUUID()}`;
      yield* storage.put(
        key,
        new StoredObject({ contentType: upload.contentType, bytes: upload.bytes }),
      );
      const at = yield* now;
      const [row] = yield* this.db
        .insert(photos)
        .values({
          storageKey: key,
          contentType: upload.contentType,
          createdAt: at,
          createdBy: actorId,
          updatedAt: at,
          updatedBy: actorId,
        })
        .returning({ id: photos.id });
      if (!row) return yield* new TodoAccessError({ message: "The photo was not recorded." });
      return row.id;
    });
  }

  /** Each photo's id: uploads stored first, those it has kept. */
  photoIds(storage: Storage, drafts: ReadonlyArray<PhotoDraftRecord>, actorId: number) {
    return Effect.forEach(drafts, (draft) =>
      draft.upload
        ? Effect.map(this.upload(storage, draft.upload, actorId), Option.some)
        : Effect.succeed(Option.fromUndefinedOr(draft.photoId)),
    ).pipe(Effect.map((ids) => ids.flatMap((id) => (Option.isSome(id) ? [id.value] : []))));
  }
}
