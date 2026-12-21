import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { StorageUtility } from "@h4hkit/skippy-storage-utility-contract";
import {
  AdvanceResult,
  type LocalDate,
  type NewTodoRecord,
  PhotoRecord,
  type RepeatRuleRecord,
  type SendBackRecord,
  type SuggestionDraftRecord,
  SuggestionRecord,
  Taken,
  TodoAccessError,
  TodoAccessTodos,
  type TodoEditRecord,
  type TodoQueryRecord,
} from "@h4hkit/skippy-todo-access-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { and, asc, between, eq, gt, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { type Context, DateTime, Effect, Option } from "effect";
import { addDays, firstOn, intervalDays, nextAfter, toBits, fromBits } from "./dates";
import { withMigrationsFolder } from "./migrations";
import { lists, photos, repeats, suggestionPhotos, suggestions, todos } from "./schema";
import {
  failing,
  type Fields,
  fieldsOf,
  fromDate,
  holdIds,
  isConflict,
  kindIds,
  kindOf,
  notTemplate,
  now,
  onNoPrivateList,
  optional,
  type RepeatRow,
  restoreDays,
  stateIds,
  type Storage,
  templateOf,
  tidy,
  TodoStore,
  toTodo,
  type Transaction,
  type Version,
  visibleTo,
} from "./shared";

/** A repeat's rule as stored; its lead days no more than the time between occurrences (FR-29). */
const ruleColumns = (rule: RepeatRuleRecord) => ({
  kindId: kindIds[rule.kind],
  weekdays: rule.kind === "weekdays" ? toBits(rule.weekdays) : null,
  every: Math.max(1, rule.every),
  leadDays: Math.min(Math.max(0, rule.leadDays), intervalDays(rule)),
});

const ruleOf = (row: RepeatRow) => ({
  kind: kindOf(row.kindId),
  weekdays: fromBits(row.weekdays),
  every: row.every,
});

/** A template's date: its first occurrence's, the anchor the others are counted from. */
const anchorOf = (template: Version) => template.row.dueOn ?? template.row.expiresOn;

/** A new occurrence on `day`, from its template: dated by the template's kind of date. */
const occurrenceOf = (template: Version, day: LocalDate): Fields => ({
  ...fieldsOf(template),
  occursOn: day,
  dueOn: template.row.expiresOn === null ? day : null,
  expiresOn: template.row.expiresOn === null ? null : day,
  stateId: stateIds.open,
  doneAt: null,
  doneBy: null,
  sentBackReason: null,
  deleted: false,
});

/** Todos, repeats, suggestions and photos. It migrates the module's tables. */
class Todos
  extends ResourceAccess.Base(TodoAccessTodos)
  implements Context.Service.Shape<typeof TodoAccessTodos>
{
  constructor(
    private readonly store: TodoStore,
    private readonly storage: Storage,
  ) {
    super();
  }

  private get db() {
    return this.store.db;
  }

  migrate() {
    return withMigrationsFolder((migrationsFolder) =>
      migrate(this.db, { migrationsFolder, migrationsSchema: "todo" }),
    ).pipe(
      Effect.asVoid,
      failing("The todos could not be migrated."),
      Effect.withSpan("TodoAccessTodos.migrate"),
    );
  }

  list(viewerId: number, query: TodoQueryRecord) {
    return Effect.gen({ self: this }, function* () {
      const found = yield* this.store.latest(
        this.db,
        notTemplate,
        eq(todos.deleted, false),
        visibleTo(viewerId),
        query.states.length === 0
          ? undefined
          : inArray(
              todos.stateId,
              query.states.map((state) => stateIds[state]),
            ),
        query.holderId === undefined ? undefined : eq(todos.holderId, query.holderId),
        query.unclaimed ? and(eq(todos.holdId, holdIds.open), isNull(todos.holderId)) : undefined,
        query.listId === undefined ? undefined : eq(todos.listId, query.listId),
      );
      return found.map(toTodo);
    }).pipe(failing("The todos could not be read."), Effect.withSpan("TodoAccessTodos.list"));
  }

  get(viewerId: number, todoId: number) {
    return Effect.gen({ self: this }, function* () {
      const found = yield* this.store.one(this.db, todoId, notTemplate, visibleTo(viewerId));
      return Option.map(Option.fromUndefinedOr(found), toTodo);
    }).pipe(failing("The todo could not be read."), Effect.withSpan("TodoAccessTodos.get"));
  }

  add(actorId: number, todo: NewTodoRecord) {
    return Effect.gen({ self: this }, function* () {
      const photoIds = yield* this.store.photoIds(this.storage, todo.photos, actorId);
      const at = yield* now;
      const fields: Fields = {
        title: todo.title,
        note: tidy(todo.note),
        listId: todo.listId ?? null,
        holdId: holdIds[todo.hold],
        holderId: todo.holderId ?? null,
        assignedBy: todo.assignedBy ?? null,
        dueOn: todo.expiresOn === undefined ? (todo.dueOn ?? null) : null,
        expiresOn: todo.expiresOn ?? null,
        rewardCents: todo.rewardCents ?? null,
        stateId: stateIds.open,
        doneAt: null,
        doneBy: null,
        sentBackReason: null,
        repeatId: null,
        occursOn: null,
        deleted: false,
        photoIds,
      };
      const added = yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const rule = todo.repeat;
          if (!rule) return yield* this.store.insertRoot(tx, fields, actorId, at);
          // A repeating todo: its rule, its hidden template, dated by the first occurrence, and
          // that first occurrence.
          const first = firstOn(rule, todo.expiresOn ?? todo.dueOn ?? todo.today);
          const [repeat] = yield* tx
            .insert(repeats)
            .values({
              ...ruleColumns(rule),
              nextOn: nextAfter(rule, first, first) ?? null,
              ended: false,
              createdAt: at,
              createdBy: actorId,
              updatedAt: at,
              updatedBy: actorId,
            })
            .returning();
          if (!repeat) return yield* new TodoAccessError({ message: "The repeat was not stored." });
          const template = yield* this.store.insertRoot(
            tx,
            {
              ...fields,
              repeatId: repeat.id,
              dueOn: fields.expiresOn === null ? first : null,
              expiresOn: fields.expiresOn === null ? null : first,
            },
            actorId,
            at,
          );
          return yield* this.store.insertRoot(tx, occurrenceOf(template, first), actorId, at);
        }),
      );
      return toTodo(added);
    }).pipe(failing("The todo could not be added."), Effect.withSpan("TodoAccessTodos.add"));
  }

  update(
    actorId: number,
    todoId: number,
    seen: number,
    edit: TodoEditRecord,
    scope: "one" | "later",
  ) {
    return Effect.gen({ self: this }, function* () {
      const photoIds = yield* this.store.photoIds(this.storage, edit.photos, actorId);
      const details = {
        title: edit.title,
        note: tidy(edit.note),
        listId: edit.listId ?? null,
        photoIds,
      };
      const changed = yield* this.store.change(
        todoId,
        actorId,
        seen,
        (current) =>
          Effect.succeed({
            ...fieldsOf(current),
            ...details,
            dueOn: edit.expiresOn === undefined ? (edit.dueOn ?? null) : null,
            expiresOn: edit.expiresOn ?? null,
          }),
        {
          after: (next, tx, at) =>
            scope === "later"
              ? this.changeLater(tx, next, details, edit, actorId, at)
              : Effect.void,
        },
      );
      return Option.map(changed, toTodo);
    }).pipe(failing("The todo could not be changed."), Effect.withSpan("TodoAccessTodos.update"));
  }

  /**
   * "This and all later" (FR-32): the template the later ones are made from, and the open ones
   * already made after this one. Past ones never change. A new rule counts from this one's date.
   */
  private changeLater(
    tx: Transaction,
    occurrence: Version,
    details: Pick<Fields, "title" | "note" | "listId" | "photoIds">,
    edit: TodoEditRecord,
    actorId: number,
    at: Date,
  ) {
    return Effect.gen({ self: this }, function* () {
      const { repeat } = occurrence;
      const day = occurrence.row.occursOn;
      if (!repeat || day === null) return;
      const [template] = yield* this.store.latest(tx, templateOf(repeat.id));
      const kept = template && anchorOf(template);
      if (!template || template.row.deleted || !kept) return;
      const expires = edit.expiresOn !== undefined;
      // A new rule counts from this one's date; the old one keeps its first occurrence's.
      const anchor = edit.repeat ? firstOn(edit.repeat, edit.expiresOn ?? edit.dueOn ?? day) : kept;
      yield* this.store.appendIfChanged(
        tx,
        template,
        {
          ...fieldsOf(template),
          ...details,
          dueOn: expires ? null : anchor,
          expiresOn: expires ? anchor : null,
        },
        actorId,
        at,
      );
      if (edit.repeat) {
        const [made] = yield* tx
          .select({ last: sql<string | null>`max(${todos.occursOn})` })
          .from(todos)
          .where(eq(todos.repeatId, repeat.id));
        const last = made?.last ?? anchor;
        yield* tx
          .update(repeats)
          .set({
            ...ruleColumns(edit.repeat),
            nextOn: nextAfter(edit.repeat, anchor, last > anchor ? last : anchor) ?? null,
            updatedAt: at,
            updatedBy: actorId,
          })
          .where(eq(repeats.id, repeat.id));
      }
      const later = yield* this.store.latest(
        tx,
        eq(todos.repeatId, repeat.id),
        gt(todos.occursOn, day),
        eq(todos.stateId, stateIds.open),
        eq(todos.deleted, false),
      );
      yield* Effect.forEach(later, (each) =>
        this.store.appendIfChanged(
          tx,
          each,
          {
            ...fieldsOf(each),
            ...details,
            dueOn: expires ? null : each.row.occursOn,
            expiresOn: expires ? each.row.occursOn : null,
          },
          actorId,
          at,
        ),
      );
    });
  }

  checkOff(actorId: number, todoId: number, seen: number, waits: boolean, today: LocalDate) {
    return this.store
      .change(
        todoId,
        actorId,
        seen,
        (current, _tx, at) =>
          Effect.succeed(
            current.row.stateId !== stateIds.open
              ? undefined
              : {
                  ...fieldsOf(current),
                  stateId: waits ? stateIds.waiting : stateIds.done,
                  doneAt: at,
                  doneBy: actorId,
                  sentBackReason: null,
                },
          ),
        {
          // One that repeats after it was last done: the next is due `every` days from today.
          after: (next, tx, at) =>
            next.repeat && next.repeat.kindId === kindIds.after_done && !next.repeat.ended
              ? tx
                  .update(repeats)
                  .set({
                    nextOn: addDays(today, next.repeat.every),
                    updatedAt: at,
                    updatedBy: actorId,
                  })
                  .where(eq(repeats.id, next.repeat.id))
              : Effect.void,
        },
      )
      .pipe(
        Effect.map(Option.map(toTodo)),
        failing("The todo could not be checked off."),
        Effect.withSpan("TodoAccessTodos.checkOff"),
      );
  }

  uncheck(actorId: number, todoId: number, seen: number) {
    return this.store
      .change(
        todoId,
        actorId,
        seen,
        (current) =>
          Effect.succeed(
            current.approved ||
              (current.row.stateId !== stateIds.done && current.row.stateId !== stateIds.waiting)
              ? undefined
              : { ...fieldsOf(current), stateId: stateIds.open, doneAt: null, doneBy: null },
          ),
        {
          // Not done after all: one that repeats after done has no next date again.
          after: (next, tx, at) =>
            next.repeat && next.repeat.kindId === kindIds.after_done
              ? tx
                  .update(repeats)
                  .set({ nextOn: null, updatedAt: at, updatedBy: actorId })
                  .where(eq(repeats.id, next.repeat.id))
              : Effect.void,
        },
      )
      .pipe(
        Effect.map(Option.map(toTodo)),
        failing("The todo could not be unchecked."),
        Effect.withSpan("TodoAccessTodos.uncheck"),
      );
  }

  remove(actorId: number, todoId: number, seen: number, scope: "one" | "later") {
    return this.store
      .change(
        todoId,
        actorId,
        seen,
        (current) => Effect.succeed({ ...fieldsOf(current), deleted: true }),
        {
          after: (next, tx, at) =>
            scope === "later" && next.repeat && next.row.occursOn !== null
              ? this.endRepeat(tx, next.repeat.id, next.row.occursOn, actorId, at)
              : Effect.void,
        },
      )
      .pipe(
        Effect.map(Option.isSome),
        failing("The todo could not be deleted."),
        Effect.withSpan("TodoAccessTodos.remove"),
      );
  }

  /** A repeat ends: its template and its open occurrences after `after` are deleted. */
  private endRepeat(
    tx: Transaction,
    repeatId: number,
    after: LocalDate | null,
    actorId: number | null,
    at: Date,
  ) {
    return Effect.gen({ self: this }, function* () {
      yield* tx
        .update(repeats)
        .set({ ended: true, nextOn: null, updatedAt: at, updatedBy: actorId })
        .where(eq(repeats.id, repeatId));
      const going = yield* this.store.latest(
        tx,
        eq(todos.repeatId, repeatId),
        eq(todos.deleted, false),
        or(
          sql`${todos.occursOn} is null`,
          and(
            after === null ? undefined : gt(todos.occursOn, after),
            eq(todos.stateId, stateIds.open),
          ),
        ),
      );
      yield* Effect.forEach(going, (each) =>
        this.store.append(tx, each, { ...fieldsOf(each), deleted: true }, actorId, at),
      );
    });
  }

  deleted(viewerId: number, since: DateTime.Utc) {
    return Effect.gen({ self: this }, function* () {
      const found = yield* this.store.latest(
        this.db,
        notTemplate,
        eq(todos.deleted, true),
        gte(todos.updatedAt, DateTime.toDateUtc(since)),
        visibleTo(viewerId),
      );
      return found
        .sort((a, b) => b.row.updatedAt.getTime() - a.row.updatedAt.getTime())
        .map(toTodo);
    }).pipe(
      failing("The deleted todos could not be read."),
      Effect.withSpan("TodoAccessTodos.deleted"),
    );
  }

  restore(actorId: number, todoId: number) {
    return this.store
      .changeAny(
        todoId,
        actorId,
        (current, _tx, at) =>
          Effect.succeed(
            current.row.deleted &&
              at.getTime() - current.row.updatedAt.getTime() <= restoreDays * 86_400_000
              ? { ...fieldsOf(current), deleted: false }
              : undefined,
          ),
        { deleted: true },
      )
      .pipe(
        Effect.map((found) => Option.filter(Option.map(found, toTodo), (todo) => !todo.deleted)),
        failing("The todo could not be restored."),
        Effect.withSpan("TodoAccessTodos.restore"),
      );
  }

  reassign(actorId: number, todoId: number, seen: number, memberId: number) {
    const assigned = (current: Version) => ({
      ...fieldsOf(current),
      holdId: holdIds.assigned,
      holderId: memberId,
      assignedBy: actorId,
    });
    return this.store
      .change(todoId, actorId, seen, (current) => Effect.succeed(assigned(current)), {
        after: (next, tx, at) => this.changeTemplate(tx, next, assigned, actorId, at),
      })
      .pipe(
        Effect.map(Option.map(toTodo)),
        failing("The todo could not be reassigned."),
        Effect.withSpan("TodoAccessTodos.reassign"),
      );
  }

  /** The same change to the template of an occurrence's repeat, for the ones made later. */
  private changeTemplate(
    tx: Transaction,
    occurrence: Version,
    change: (current: Version) => Fields,
    actorId: number,
    at: Date,
  ) {
    return Effect.gen({ self: this }, function* () {
      if (!occurrence.repeat) return;
      const [template] = yield* this.store.latest(tx, templateOf(occurrence.repeat.id));
      if (template && !template.row.deleted) {
        const fields = change(template);
        yield* this.store.appendIfChanged(
          tx,
          template,
          {
            ...fields,
            occursOn: null,
            dueOn: template.row.dueOn,
            expiresOn: template.row.expiresOn,
          },
          actorId,
          at,
        );
      }
    });
  }

  reoffer(actorId: number, todoId: number, expiresOn: LocalDate) {
    return this.store
      .changeAny(todoId, actorId, (current) =>
        Effect.succeed(
          current.row.stateId !== stateIds.open
            ? undefined
            : { ...fieldsOf(current), dueOn: null, expiresOn, sentBackReason: null },
        ),
      )
      .pipe(
        Effect.map(Option.map(toTodo)),
        failing("The todo could not be offered again."),
        Effect.withSpan("TodoAccessTodos.reoffer"),
      );
  }

  claim(actorId: number, todoId: number) {
    return this.store
      .changeAny(todoId, actorId, (current) => {
        const { row } = current;
        if (row.holdId !== holdIds.open || row.holderId === actorId)
          return Effect.succeed(undefined);
        if (row.holderId !== null || row.stateId !== stateIds.open) {
          return Effect.fail(new Taken({ todoId }));
        }
        return Effect.succeed({ ...fieldsOf(current), holderId: actorId, sentBackReason: null });
      })
      .pipe(
        Effect.map(Option.map(toTodo)),
        failing("The todo could not be claimed."),
        Effect.withSpan("TodoAccessTodos.claim"),
      );
  }

  release(actorId: number, todoId: number) {
    return this.store
      .changeAny(todoId, actorId, (current) =>
        Effect.succeed(
          current.row.holdId !== holdIds.open ||
            current.row.holderId === null ||
            current.row.stateId !== stateIds.open
            ? undefined
            : { ...fieldsOf(current), holderId: null },
        ),
      )
      .pipe(
        Effect.map(Option.map(toTodo)),
        failing("The todo could not be released."),
        Effect.withSpan("TodoAccessTodos.release"),
      );
  }

  reward(actorId: number, todoId: number, seen: number, amountCents: Option.Option<number>) {
    const rewarded = (current: Version) => ({
      ...fieldsOf(current),
      rewardCents: Option.getOrNull(amountCents),
    });
    return this.store
      .change(
        todoId,
        actorId,
        seen,
        (current) => Effect.succeed(current.approved ? undefined : rewarded(current)),
        { after: (next, tx, at) => this.changeTemplate(tx, next, rewarded, actorId, at) },
      )
      .pipe(
        Effect.map(Option.map(toTodo)),
        failing("The reward could not be set."),
        Effect.withSpan("TodoAccessTodos.reward"),
      );
  }

  waiting() {
    return Effect.gen({ self: this }, function* () {
      const found = yield* this.store.latest(
        this.db,
        notTemplate,
        eq(todos.deleted, false),
        eq(todos.stateId, stateIds.waiting),
      );
      return found
        .sort((a, b) => (a.row.doneAt?.getTime() ?? 0) - (b.row.doneAt?.getTime() ?? 0))
        .map(toTodo);
    }).pipe(
      failing("The waiting todos could not be read."),
      Effect.withSpan("TodoAccessTodos.waiting"),
    );
  }

  sendBack(actorId: number, todoId: number, seen: number, back: SendBackRecord) {
    return this.store
      .change(todoId, actorId, seen, (current) =>
        Effect.succeed(
          current.row.stateId !== stateIds.waiting
            ? undefined
            : {
                ...fieldsOf(current),
                stateId: stateIds.open,
                doneAt: null,
                doneBy: null,
                sentBackReason: back.reason,
                ...(back.expiresOn === undefined ? {} : { expiresOn: back.expiresOn, dueOn: null }),
              },
        ),
      )
      .pipe(
        Effect.map(Option.map(toTodo)),
        failing("The todo could not be sent back."),
        Effect.withSpan("TodoAccessTodos.sendBack"),
      );
  }

  dated(from: LocalDate, to: LocalDate) {
    return Effect.gen({ self: this }, function* () {
      const found = yield* this.store.latest(
        this.db,
        notTemplate,
        eq(todos.deleted, false),
        inArray(todos.stateId, [stateIds.open, stateIds.waiting]),
        onNoPrivateList,
        or(between(todos.dueOn, from, to), between(todos.expiresOn, from, to)),
      );
      return found.map(toTodo);
    }).pipe(
      failing("The dated todos could not be read."),
      Effect.withSpan("TodoAccessTodos.dated"),
    );
  }

  advance(today: LocalDate) {
    return Effect.gen({ self: this }, function* () {
      const due = yield* this.db
        .select({ id: repeats.id })
        .from(repeats)
        .where(
          and(
            eq(repeats.ended, false),
            sql`${repeats.nextOn} - ${repeats.leadDays} <= ${today}::date`,
          ),
        );
      let created = 0;
      for (const { id } of due) created += yield* this.advanceOne(id, today);
      const missed = yield* this.markMissed(today);
      return new AdvanceResult({ created, missed });
    }).pipe(
      failing("The repeats could not be advanced."),
      Effect.withSpan("TodoAccessTodos.advance"),
    );
  }

  /**
   * Makes each occurrence of one repeat that is due to appear by `today`. The repeat is locked
   * while it is advanced, and each occurrence is made once (unique on repeat and date), so a
   * second run, or two at once, make nothing more.
   */
  private advanceOne(repeatId: number, today: LocalDate) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const [repeat] = yield* tx
            .select()
            .from(repeats)
            .where(eq(repeats.id, repeatId))
            .for("update");
          if (!repeat || repeat.ended) return 0;
          const [template] = yield* this.store.latest(tx, templateOf(repeat.id));
          const anchor = template && anchorOf(template);
          if (!template || template.row.deleted || !anchor) return 0;
          const rule = ruleOf(repeat);
          let next = repeat.nextOn;
          let created = 0;
          while (next !== null && addDays(next, -repeat.leadDays) <= today) {
            const [exists] = yield* tx
              .select({ id: todos.id })
              .from(todos)
              .where(
                and(eq(todos.repeatId, repeat.id), eq(todos.occursOn, next), eq(todos.version, 1)),
              );
            if (!exists) {
              yield* this.store.insertRoot(tx, occurrenceOf(template, next), null, at);
              created += 1;
            }
            next = nextAfter(rule, anchor, next) ?? null;
          }
          yield* tx
            .update(repeats)
            .set({ nextOn: next, updatedAt: at, updatedBy: null })
            .where(eq(repeats.id, repeat.id));
          return created;
        }),
      );
    });
  }

  /**
   * An occurrence still open after its date, once a later one has appeared, is missed (FR-30).
   * One waiting for approval isn't, and one that repeats after done is never replaced (FR-31).
   */
  private markMissed(today: LocalDate) {
    return Effect.gen({ self: this }, function* () {
      const late = yield* this.store.latest(
        this.db,
        eq(todos.deleted, false),
        eq(todos.stateId, stateIds.open),
        lt(todos.occursOn, today),
        sql`exists (select 1 from "todo"."repeats" as "r" where "r"."id" = ${todos.repeatId} and "r"."kind_id" <> ${kindIds.after_done})`,
        sql`exists (select 1 from "todo"."todos" as "later" where "later"."repeat_id" = ${todos.repeatId} and "later"."occurs_on" > ${todos.occursOn})`,
      );
      let missed = 0;
      for (const each of late) {
        const done = yield* this.store
          .change(each.row.rootTodoId, null, each.row.version, (current) =>
            Effect.succeed(
              current.row.stateId === stateIds.open
                ? { ...fieldsOf(current), stateId: stateIds.missed }
                : undefined,
            ),
          )
          .pipe(Effect.catchTag("StaleVersion", () => Effect.succeed(Option.none())));
        if (Option.isSome(done)) missed += 1;
      }
      return missed;
    });
  }

  suggestions(memberId: number) {
    return Effect.gen({ self: this }, function* () {
      const rows = yield* this.db
        .select()
        .from(suggestions)
        .where(or(eq(suggestions.memberId, memberId), eq(suggestions.createdBy, memberId)))
        .orderBy(asc(suggestions.createdAt));
      return yield* this.withPhotos(rows);
    }).pipe(
      failing("The suggestions could not be read."),
      Effect.withSpan("TodoAccessTodos.suggestions"),
    );
  }

  private withPhotos(rows: ReadonlyArray<typeof suggestions.$inferSelect>) {
    return Effect.gen({ self: this }, function* () {
      if (rows.length === 0) return [] as Array<SuggestionRecord>;
      const pictures = yield* this.db
        .select()
        .from(suggestionPhotos)
        .where(
          inArray(
            suggestionPhotos.suggestionId,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(asc(suggestionPhotos.position));
      return rows.map(
        (row) =>
          new SuggestionRecord({
            id: row.id,
            memberId: row.memberId,
            title: row.title,
            ...optional("note", row.note),
            ...optional("dueOn", row.dueOn),
            photoIds: pictures
              .filter((each) => each.suggestionId === row.id)
              .map((each) => each.photoId),
            createdAt: fromDate(row.createdAt),
            ...optional("createdBy", row.createdBy),
          }),
      );
    });
  }

  suggest(actorId: number, memberId: number, draft: SuggestionDraftRecord) {
    return Effect.gen({ self: this }, function* () {
      const photoIds = yield* this.store.photoIds(this.storage, draft.photos, actorId);
      const at = yield* now;
      const row = yield* this.db.transaction((tx) =>
        Effect.gen(function* () {
          const [added] = yield* tx
            .insert(suggestions)
            .values({
              memberId,
              title: draft.title,
              note: tidy(draft.note),
              dueOn: draft.dueOn ?? null,
              createdAt: at,
              createdBy: actorId,
              updatedAt: at,
              updatedBy: actorId,
            })
            .returning();
          if (!added) {
            return yield* new TodoAccessError({ message: "The suggestion was not stored." });
          }
          if (photoIds.length > 0) {
            yield* tx.insert(suggestionPhotos).values(
              photoIds.map((photoId, position) => ({
                suggestionId: added.id,
                position,
                photoId,
              })),
            );
          }
          return added;
        }),
      );
      const [suggestion] = yield* this.withPhotos([row]);
      if (!suggestion)
        return yield* new TodoAccessError({ message: "The suggestion was not stored." });
      return suggestion;
    }).pipe(
      failing("The suggestion could not be made."),
      Effect.withSpan("TodoAccessTodos.suggest"),
    );
  }

  accept(actorId: number, suggestionId: number) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const [suggestion] = yield* tx
            .delete(suggestions)
            .where(and(eq(suggestions.id, suggestionId), eq(suggestions.memberId, actorId)))
            .returning();
          if (!suggestion) return Option.none();
          const pictures = yield* tx
            .select()
            .from(suggestionPhotos)
            .where(eq(suggestionPhotos.suggestionId, suggestion.id))
            .orderBy(asc(suggestionPhotos.position));
          const added = yield* this.store.insertRoot(
            tx,
            {
              title: suggestion.title,
              note: suggestion.note,
              listId: null,
              holdId: holdIds.own,
              holderId: actorId,
              assignedBy: null,
              dueOn: suggestion.dueOn,
              expiresOn: null,
              rewardCents: null,
              stateId: stateIds.open,
              doneAt: null,
              doneBy: null,
              sentBackReason: null,
              repeatId: null,
              occursOn: null,
              deleted: false,
              photoIds: pictures.map((each) => each.photoId),
            },
            actorId,
            at,
          );
          return Option.some(toTodo(added));
        }),
      );
    }).pipe(
      failing("The suggestion could not be accepted."),
      Effect.withSpan("TodoAccessTodos.accept"),
    );
  }

  closeSuggestion(actorId: number, suggestionId: number) {
    return this.db
      .delete(suggestions)
      .where(
        and(
          eq(suggestions.id, suggestionId),
          or(eq(suggestions.memberId, actorId), eq(suggestions.createdBy, actorId)),
        ),
      )
      .returning({ id: suggestions.id })
      .pipe(
        Effect.map((removed) => removed.length > 0),
        failing("The suggestion could not be closed."),
        Effect.withSpan("TodoAccessTodos.closeSuggestion"),
      );
  }

  photo(viewerId: number, photoId: number) {
    return Effect.gen({ self: this }, function* () {
      const [row] = yield* this.db
        .select()
        .from(photos)
        .where(
          and(
            eq(photos.id, photoId),
            // On a todo the viewer may read (FR-38), or on a suggestion for or from them.
            sql`(exists (select 1 from "todo"."todo_photos" as "tp" join "todo"."todos" as "t" on "t"."id" = "tp"."version_id"
                  where "tp"."photo_id" = ${photos.id}
                    and ("t"."list_id" is null or exists (select 1 from "todo"."lists" as "l" where "l"."id" = "t"."list_id" and (not "l"."private" or "l"."created_by" = ${viewerId}))))
              or exists (select 1 from "todo"."suggestion_photos" as "sp" join "todo"."suggestions" as "s" on "s"."id" = "sp"."suggestion_id"
                  where "sp"."photo_id" = ${photos.id} and (${viewerId} in ("s"."member_id", "s"."created_by"))))`,
          ),
        );
      if (!row) return Option.none();
      const object = yield* this.storage.get(row.storageKey);
      return Option.map(
        object,
        (found) =>
          new PhotoRecord({ id: row.id, contentType: row.contentType, bytes: found.bytes }),
      );
    }).pipe(failing("The photo could not be read."), Effect.withSpan("TodoAccessTodos.photo"));
  }

  removeMember(actorId: number, memberId: number) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          // Their private lists, and every todo on them, go: none becomes visible to others.
          const own = yield* tx
            .select({ id: lists.id })
            .from(lists)
            .where(and(eq(lists.createdBy, memberId), eq(lists.private, true)));
          const privateIds = own.map((each) => each.id);
          const held = yield* this.store.latest(
            tx,
            eq(todos.deleted, false),
            or(
              eq(todos.holderId, memberId),
              privateIds.length === 0 ? undefined : inArray(todos.listId, privateIds),
            ),
          );
          for (const each of held) {
            const { row } = each;
            const open = row.stateId === stateIds.open || row.stateId === stateIds.waiting;
            const onPrivate = row.listId !== null && privateIds.includes(row.listId);
            if (onPrivate || (row.holdId === holdIds.own && open)) {
              // Their own open todos, and their private lists' todos, are deleted; a template's
              // repeat ends.
              if (row.repeatId !== null && row.occursOn === null) {
                yield* this.endRepeat(tx, row.repeatId, null, actorId, at);
              } else {
                yield* this.store.append(
                  tx,
                  each,
                  { ...fieldsOf(each), deleted: true },
                  actorId,
                  at,
                );
              }
            } else if (row.holdId !== holdIds.own && open) {
              // Assigned to or claimed by them: up for grabs again (FR-45).
              yield* this.store.append(
                tx,
                each,
                {
                  ...fieldsOf(each),
                  holdId: holdIds.open,
                  holderId: null,
                  stateId: stateIds.open,
                  doneAt: null,
                  doneBy: null,
                },
                actorId,
                at,
              );
            }
            // Done and missed ones stay under their name (FR-46).
          }
          if (privateIds.length > 0) yield* tx.delete(lists).where(inArray(lists.id, privateIds));
          yield* tx
            .delete(suggestions)
            .where(or(eq(suggestions.memberId, memberId), eq(suggestions.createdBy, memberId)));
        }),
      );
    }).pipe(
      Effect.retry({ times: 3, while: isConflict }),
      failing("The member's todos could not be removed."),
      Effect.withSpan("TodoAccessTodos.removeMember"),
    );
  }
}

/** Todos, repeats and suggestions in Postgres, with photos in the bucket. */
export const TodoAccessTodosPostgres = ResourceAccess.layer(
  TodoAccessTodos,
  Effect.gen(function* () {
    const { drizzle } = yield* DatabaseUtility;
    const storage = yield* StorageUtility;
    return new Todos(new TodoStore(drizzle), storage);
  }),
);
