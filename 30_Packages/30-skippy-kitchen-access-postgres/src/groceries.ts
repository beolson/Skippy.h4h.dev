import {
  DuplicateName,
  type ItemDraftRecord,
  KitchenAccessError,
  KitchenAccessGroceries,
  PhotoRecord,
  StoreRecord,
} from "@h4hkit/skippy-kitchen-access-contract";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { StorageUtility } from "@h4hkit/skippy-storage-utility-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { type Context, DateTime, Effect, Option } from "effect";
import {
  type Fields,
  fieldsOf,
  Items,
  stateAt,
  stateIds,
  toItem,
  unchanged,
  type Version,
} from "./items";
import { withMigrationsFolder } from "./migrations";
import { groceryItems, itemStores, photos, products, stores } from "./schema";
import {
  failing,
  isConflict,
  KitchenStore,
  type Storage,
  nameKey,
  now,
  retryConflicts,
  tidy,
  type Transaction,
} from "./shared";

/** The grocery list, its history and the stores. It migrates the module's tables. */
class KitchenGroceries
  extends ResourceAccess.Base(KitchenAccessGroceries)
  implements Context.Service.Shape<typeof KitchenAccessGroceries>
{
  private readonly items: Items;

  constructor(
    private readonly store: KitchenStore,
    private readonly storage: Storage,
  ) {
    super();
    this.items = new Items(store);
  }

  private get db() {
    return this.store.db;
  }

  migrate() {
    return withMigrationsFolder((migrationsFolder) =>
      migrate(this.db, { migrationsFolder, migrationsSchema: "kitchen" }),
    ).pipe(
      Effect.asVoid,
      failing("The kitchen could not be migrated."),
      Effect.withSpan("KitchenAccessGroceries.migrate"),
    );
  }

  list() {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      const all = yield* this.items.latest(this.db);
      return all
        .filter((each) => !each.row.deleted && stateAt(each.row, at) !== "bought")
        .sort(
          (a, b) =>
            a.row.createdAt.getTime() - b.row.createdAt.getTime() ||
            a.row.rootItemId - b.row.rootItemId,
        )
        .map((each) => toItem(each, at));
    }).pipe(failing("The list could not be read."), Effect.withSpan("KitchenAccessGroceries.list"));
  }

  get(itemId: number) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      const [found] = yield* this.items.latest(this.db, eq(groceryItems.rootItemId, itemId));
      return found && !found.row.deleted ? Option.some(toItem(found, at)) : Option.none();
    }).pipe(failing("The item could not be read."), Effect.withSpan("KitchenAccessGroceries.get"));
  }

  add(actorId: number, draft: ItemDraftRecord, duplicate: "refuse" | "allow") {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      if (duplicate === "refuse") {
        const existing = yield* this.onList(nameKey(draft.name), at);
        if (existing) return yield* new DuplicateName({ name: draft.name, existing });
      }
      const photoId = yield* this.photoOf(draft, actorId);
      const version = yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const product = yield* this.store.product(tx, draft.name, actorId, at);
          return yield* this.items.insertRoot(
            tx,
            {
              ...detailsOf(draft, product.id, photoId),
              stateId: stateIds.to_get,
              checkedAt: null,
              notFoundAt: null,
              notFoundStoreId: null,
              wrongReason: null,
              deleted: false,
            },
            actorId,
            at,
          );
        }),
      );
      return toItem(version, at);
    }).pipe(failing("The item could not be added."), Effect.withSpan("KitchenAccessGroceries.add"));
  }

  /** The item of this product on the list, if any. */
  private onList(key: string, at: Date) {
    return Effect.gen({ self: this }, function* () {
      const [product] = yield* this.db.select().from(products).where(eq(products.nameKey, key));
      if (!product) return undefined;
      const items = yield* this.items.latest(this.db, eq(groceryItems.productId, product.id));
      const found = items.find((each) => !each.row.deleted && stateAt(each.row, at) !== "bought");
      return found ? toItem(found, at) : undefined;
    });
  }

  private photoOf(draft: ItemDraftRecord, actorId: number) {
    return draft.upload
      ? this.store.upload(this.storage, draft.upload, actorId)
      : Effect.succeed(draft.photoId ?? null);
  }

  update(actorId: number, itemId: number, draft: ItemDraftRecord) {
    return Effect.gen({ self: this }, function* () {
      const photoId = yield* this.photoOf(draft, actorId);
      return yield* this.change(itemId, actorId, (current, tx, at) =>
        Effect.map(this.store.product(tx, draft.name, actorId, at), (product) => ({
          ...fieldsOf(current),
          ...detailsOf(draft, product.id, photoId),
        })),
      );
    }).pipe(
      failing("The item could not be changed."),
      Effect.withSpan("KitchenAccessGroceries.update"),
    );
  }

  remove(actorId: number, itemId: number) {
    return this.change(itemId, actorId, (current) =>
      Effect.succeed({ ...fieldsOf(current), deleted: true }),
    ).pipe(
      Effect.map(Option.isSome),
      failing("The item could not be removed."),
      Effect.withSpan("KitchenAccessGroceries.remove"),
    );
  }

  copy(actorId: number, itemId: number) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const [source] = yield* this.items.latest(tx, eq(groceryItems.rootItemId, itemId));
          if (!source) return Option.none();
          const added = yield* this.items.insertRoot(
            tx,
            {
              ...fieldsOf(source),
              stateId: stateIds.to_get,
              checkedAt: null,
              notFoundAt: null,
              notFoundStoreId: null,
              wrongReason: null,
              deleted: false,
            },
            actorId,
            at,
          );
          return Option.some(toItem(added, at));
        }),
      );
    }).pipe(
      failing("The item could not be added."),
      Effect.withSpan("KitchenAccessGroceries.copy"),
    );
  }

  staples(since: DateTime.Utc, limit: number) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      const from = DateTime.toDateUtc(since).getTime();
      const bought = (yield* this.items.latest(this.db)).filter(
        (each) =>
          !each.row.deleted &&
          stateAt(each.row, at) === "bought" &&
          each.row.checkedAt !== null &&
          each.row.checkedAt.getTime() >= from,
      );
      const byProduct = new Map<number, { count: number; last: Version }>();
      for (const each of bought) {
        const seen = byProduct.get(each.row.productId);
        if (!seen) byProduct.set(each.row.productId, { count: 1, last: each });
        else {
          seen.count += 1;
          if (each.row.checkedAt!.getTime() > seen.last.row.checkedAt!.getTime()) seen.last = each;
        }
      }
      return [...byProduct.values()]
        .sort(
          (a, b) =>
            b.count - a.count || b.last.row.checkedAt!.getTime() - a.last.row.checkedAt!.getTime(),
        )
        .slice(0, limit)
        .map((each) => toItem(each.last, at));
    }).pipe(
      failing("The staples could not be read."),
      Effect.withSpan("KitchenAccessGroceries.staples"),
    );
  }

  checkOff(actorId: number, itemId: number) {
    return this.change(itemId, actorId, (current, _tx, at) =>
      Effect.succeed(
        stateAt(current.row, at) !== "to_get"
          ? undefined // already in the cart or bought: checked off once (FR-21)
          : {
              ...fieldsOf(current),
              stateId: stateIds.in_cart,
              checkedAt: at,
              notFoundAt: null,
              notFoundStoreId: null,
              wrongReason: null,
            },
      ),
    ).pipe(
      failing("The item could not be checked off."),
      Effect.withSpan("KitchenAccessGroceries.checkOff"),
    );
  }

  uncheck(actorId: number, itemId: number) {
    return this.change(itemId, actorId, (current, _tx, at) =>
      Effect.succeed(
        stateAt(current.row, at) !== "in_cart"
          ? undefined
          : { ...fieldsOf(current), stateId: stateIds.to_get, checkedAt: null },
      ),
    ).pipe(
      failing("The item could not be unchecked."),
      Effect.withSpan("KitchenAccessGroceries.uncheck"),
    );
  }

  markNotFound(actorId: number, itemId: number, storeId: Option.Option<number>) {
    return this.change(itemId, actorId, (current, _tx, at) =>
      Effect.succeed(
        stateAt(current.row, at) !== "to_get"
          ? undefined
          : {
              ...fieldsOf(current),
              notFoundAt: at,
              notFoundStoreId: Option.getOrNull(storeId),
            },
      ),
    ).pipe(
      failing("The item could not be marked."),
      Effect.withSpan("KitchenAccessGroceries.markNotFound"),
    );
  }

  clearNotFound(actorId: number, itemId: number) {
    return this.change(itemId, actorId, (current) =>
      Effect.succeed({ ...fieldsOf(current), notFoundAt: null, notFoundStoreId: null }),
    ).pipe(
      failing("The item could not be changed."),
      Effect.withSpan("KitchenAccessGroceries.clearNotFound"),
    );
  }

  confirm(actorId: number, itemIds: ReadonlyArray<number>) {
    return Effect.forEach(
      [...new Set(itemIds)],
      (itemId) =>
        this.change(itemId, actorId, (current) =>
          Effect.succeed(
            current.row.stateId !== stateIds.in_cart
              ? undefined
              : { ...fieldsOf(current), stateId: stateIds.bought },
          ),
        ),
      { discard: true },
    ).pipe(
      failing("The items could not be confirmed."),
      Effect.withSpan("KitchenAccessGroceries.confirm"),
    );
  }

  markWrong(actorId: number, itemId: number, reason: string) {
    return this.change(itemId, actorId, (current, _tx, at) =>
      Effect.succeed(
        stateAt(current.row, at) !== "in_cart"
          ? undefined
          : {
              ...fieldsOf(current),
              stateId: stateIds.to_get,
              checkedAt: null,
              wrongReason: tidy(reason) ?? "Wrong one",
            },
      ),
    ).pipe(
      failing("The item could not be marked."),
      Effect.withSpan("KitchenAccessGroceries.markWrong"),
    );
  }

  history(itemId: number) {
    return Effect.gen({ self: this }, function* () {
      const versions = yield* this.items.versions(this.db, itemId);
      const names = yield* this.items.storeNames(this.db);
      return versions.map((each) => this.items.toVersionRecord(each, names));
    }).pipe(
      failing("The history could not be read."),
      Effect.withSpan("KitchenAccessGroceries.history"),
    );
  }

  photo(photoId: number) {
    return Effect.gen({ self: this }, function* () {
      const [row] = yield* this.db.select().from(photos).where(eq(photos.id, photoId));
      if (!row) return Option.none();
      const object = yield* this.storage.get(row.storageKey);
      return Option.map(
        object,
        (found) =>
          new PhotoRecord({ id: row.id, contentType: row.contentType, bytes: found.bytes }),
      );
    }).pipe(
      failing("The photo could not be read."),
      Effect.withSpan("KitchenAccessGroceries.photo"),
    );
  }

  stores() {
    return this.db
      .select()
      .from(stores)
      .orderBy(asc(stores.name))
      .pipe(
        Effect.map((rows) => rows.map((row) => new StoreRecord({ id: row.id, name: row.name }))),
        failing("The stores could not be read."),
        Effect.withSpan("KitchenAccessGroceries.stores"),
      );
  }

  addStore(actorId: number, name: string) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      const [row] = yield* this.db
        .insert(stores)
        .values({ name, createdAt: at, createdBy: actorId, updatedAt: at, updatedBy: actorId })
        .returning();
      if (!row) return yield* new KitchenAccessError({ message: "The store was not stored." });
      return new StoreRecord({ id: row.id, name: row.name });
    }).pipe(
      Effect.catchIf(isConflict, () => Effect.fail(new DuplicateName({ name }))),
      failing("The store could not be added."),
      Effect.withSpan("KitchenAccessGroceries.addStore"),
    );
  }

  renameStore(actorId: number, storeId: number, name: string) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      const [row] = yield* this.db
        .update(stores)
        .set({ name, updatedAt: at, updatedBy: actorId })
        .where(eq(stores.id, storeId))
        .returning();
      return row ? Option.some(new StoreRecord({ id: row.id, name: row.name })) : Option.none();
    }).pipe(
      Effect.catchIf(isConflict, () => Effect.fail(new DuplicateName({ name }))),
      failing("The store could not be renamed."),
      Effect.withSpan("KitchenAccessGroceries.renameStore"),
    );
  }

  removeStore(_actorId: number, storeId: number) {
    return this.db
      .transaction((tx) =>
        Effect.gen(function* () {
          // Its tags go from every version, and couldn't-find marks forget it; the items stay.
          yield* tx.delete(itemStores).where(eq(itemStores.storeId, storeId));
          yield* tx
            .update(groceryItems)
            .set({ notFoundStoreId: null })
            .where(eq(groceryItems.notFoundStoreId, storeId));
          const removed = yield* tx.delete(stores).where(eq(stores.id, storeId)).returning();
          return removed.length > 0;
        }),
      )
      .pipe(
        failing("The store could not be removed."),
        Effect.withSpan("KitchenAccessGroceries.removeStore"),
      );
  }

  /**
   * Appends a version after an item's latest, as `decide` says, or leaves it when it says nothing
   * (or nothing would change). None when there is no such item, or it was removed. Two changes from
   * the same version can't both land (`previous_id` is unique): the second is retried from the new
   * latest, where `decide` sees the first's result.
   */
  private change<E>(
    itemId: number,
    actorId: number,
    decide: (current: Version, tx: Transaction, at: Date) => Effect.Effect<Fields | undefined, E>,
  ) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const [current] = yield* this.items.latest(tx, eq(groceryItems.rootItemId, itemId));
          if (!current || current.row.deleted) return Option.none();
          const fields = yield* decide(current, tx, at);
          if (!fields || unchanged(current, fields)) return Option.some(toItem(current, at));
          const next = yield* this.items.append(tx, current, fields, actorId, at);
          return Option.some(toItem(next, at));
        }),
      );
    }).pipe(Effect.retry({ schedule: retryConflicts, while: isConflict }));
  }
}

const detailsOf = (draft: ItemDraftRecord, productId: number, photoId: number | null) => ({
  productId,
  quantity: tidy(draft.quantity) ?? null,
  note: tidy(draft.note) ?? null,
  photoId,
  storeIds: [...new Set(draft.storeIds)],
});

/** The grocery list and the stores, in Postgres, with photos in the bucket. */
export const KitchenAccessGroceriesPostgres = ResourceAccess.layer(
  KitchenAccessGroceries,
  Effect.gen(function* () {
    const { drizzle } = yield* DatabaseUtility;
    const storage = yield* StorageUtility;
    return new KitchenGroceries(new KitchenStore(drizzle), storage);
  }),
);
