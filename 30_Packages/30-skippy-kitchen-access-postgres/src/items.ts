/** Grocery items' versions: reading, appending and mapping them. Private to the package. */
import {
  ItemRecord,
  type ItemState,
  ItemVersionRecord,
  KitchenAccessError,
  StoreRecord,
} from "@h4hkit/skippy-kitchen-access-contract";
import { asc, desc, eq, inArray, type SQL } from "drizzle-orm";
import { Effect } from "effect";
import { groceryItems, itemStores, products, stores } from "./schema";
import {
  type Database,
  fromDate,
  type KitchenStore,
  optional,
  type Query,
  type Transaction,
} from "./shared";

/** The `item_states` lookup, as seeded. */
export const stateIds = { to_get: 1, in_cart: 2, bought: 3 } as const satisfies Record<
  ItemState,
  number
>;
const stateCodes: Record<number, ItemState> = { 1: "to_get", 2: "in_cart", 3: "bought" };

/** How long an item stays in the cart before it counts as bought (FR-24). */
export const cartHours = 24;

export type ItemRow = typeof groceryItems.$inferSelect;

/** One stored version, with its product's name and its store tags. */
export interface Version {
  readonly row: ItemRow;
  readonly name: string;
  readonly storeIds: ReadonlyArray<number>;
}

/** What a new version can change. */
export interface Fields {
  readonly productId: number;
  readonly quantity: string | null;
  readonly note: string | null;
  readonly photoId: number | null;
  readonly stateId: number;
  readonly checkedAt: Date | null;
  readonly notFoundAt: Date | null;
  readonly notFoundStoreId: number | null;
  readonly wrongReason: string | null;
  readonly deleted: boolean;
  readonly storeIds: ReadonlyArray<number>;
}

export const fieldsOf = (version: Version): Fields => ({
  productId: version.row.productId,
  quantity: version.row.quantity,
  note: version.row.note,
  photoId: version.row.photoId,
  stateId: version.row.stateId,
  checkedAt: version.row.checkedAt,
  notFoundAt: version.row.notFoundAt,
  notFoundStoreId: version.row.notFoundStoreId,
  wrongReason: version.row.wrongReason,
  deleted: version.row.deleted,
  storeIds: version.storeIds,
});

const same = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;

export const unchanged = (current: Version, fields: Fields) => {
  const before = fieldsOf(current);
  return (Object.keys(fields) as Array<keyof Fields>).every((key) =>
    key === "storeIds"
      ? [...before.storeIds].sort((a, b) => a - b).join() ===
        [...fields.storeIds].sort((a, b) => a - b).join()
      : same(before[key], fields[key]),
  );
};

/** The state an item reads as at `now`: in the cart for over 24 hours is bought (FR-24). */
export const stateAt = (row: ItemRow, now: Date): ItemState => {
  const state = stateCodes[row.stateId] ?? "to_get";
  if (state !== "in_cart" || !row.checkedAt) return state;
  return now.getTime() - row.checkedAt.getTime() >= cartHours * 3_600_000 ? "bought" : state;
};

export const toItem = (version: Version, now: Date): ItemRecord => {
  const { row } = version;
  return new ItemRecord({
    id: row.rootItemId,
    version: row.version,
    productId: row.productId,
    name: version.name,
    ...optional("quantity", row.quantity),
    ...optional("note", row.note),
    ...optional("photoId", row.photoId),
    state: stateAt(row, now),
    storeIds: [...version.storeIds].sort((a, b) => a - b),
    ...optional("checkedAt", row.checkedAt && fromDate(row.checkedAt)),
    ...optional("notFoundAt", row.notFoundAt && fromDate(row.notFoundAt)),
    ...optional("notFoundStoreId", row.notFoundStoreId),
    ...optional("wrongReason", row.wrongReason),
    createdAt: fromDate(row.createdAt),
    ...optional("createdBy", row.createdBy),
    updatedAt: fromDate(row.updatedAt),
    ...optional("updatedBy", row.updatedBy),
  });
};

/** Reads and writes items' versions. Each grocery service holds one, over the module's store. */
export class Items {
  constructor(readonly store: KitchenStore) {}

  /** The latest version of each item matching `where` (on what every version shares). */
  latest(q: Query, where?: SQL) {
    return Effect.gen({ self: this }, function* () {
      const rows = yield* (q as Database)
        .selectDistinctOn([groceryItems.rootItemId], { row: groceryItems, name: products.name })
        .from(groceryItems)
        .innerJoin(products, eq(products.id, groceryItems.productId))
        .where(where)
        .orderBy(groceryItems.rootItemId, desc(groceryItems.version));
      return yield* this.withStores(q, rows);
    });
  }

  /** Every version of one item, oldest first. */
  versions(q: Query, itemId: number) {
    return Effect.gen({ self: this }, function* () {
      const rows = yield* (q as Database)
        .select({ row: groceryItems, name: products.name })
        .from(groceryItems)
        .innerJoin(products, eq(products.id, groceryItems.productId))
        .where(eq(groceryItems.rootItemId, itemId))
        .orderBy(asc(groceryItems.version));
      return yield* this.withStores(q, rows);
    });
  }

  private withStores(
    q: Query,
    rows: ReadonlyArray<{ readonly row: ItemRow; readonly name: string }>,
  ) {
    return Effect.gen(function* () {
      if (rows.length === 0) return [] as Array<Version>;
      const tags = yield* (q as Database)
        .select()
        .from(itemStores)
        .where(
          inArray(
            itemStores.versionId,
            rows.map(({ row }) => row.id),
          ),
        );
      return rows.map(({ row, name }): Version => ({
        row,
        name,
        storeIds: tags.filter((tag) => tag.versionId === row.id).map((tag) => tag.storeId),
      }));
    });
  }

  /** Version 1 of a new item; its id is reserved first, and is also its root's. */
  insertRoot(tx: Transaction, fields: Fields, actorId: number, at: Date) {
    return Effect.gen({ self: this }, function* () {
      const id = yield* this.store.reserve(tx, "kitchen.grocery_items");
      const { storeIds, ...columns } = fields;
      const [row] = yield* tx
        .insert(groceryItems)
        .values({
          ...columns,
          id,
          rootItemId: id,
          version: 1,
          previousId: null,
          createdAt: at,
          createdBy: actorId,
          updatedAt: at,
          updatedBy: actorId,
        })
        .returning();
      if (!row) return yield* new KitchenAccessError({ message: "The item was not stored." });
      yield* this.tag(tx, row.id, storeIds);
      return yield* this.one(tx, row.rootItemId);
    });
  }

  /** A version after `current` with `fields`, made by `actorId`. */
  append(tx: Transaction, current: Version, fields: Fields, actorId: number, at: Date) {
    return Effect.gen({ self: this }, function* () {
      const { id: _id, ...kept } = current.row;
      const { storeIds, ...columns } = fields;
      const [row] = yield* tx
        .insert(groceryItems)
        .values({
          ...kept,
          ...columns,
          version: current.row.version + 1,
          previousId: current.row.id,
          updatedAt: at,
          updatedBy: actorId,
        })
        .returning();
      if (!row) return yield* new KitchenAccessError({ message: "The item was not stored." });
      yield* this.tag(tx, row.id, storeIds);
      return yield* this.one(tx, row.rootItemId);
    });
  }

  private one(q: Query, itemId: number) {
    return Effect.gen({ self: this }, function* () {
      const [version] = yield* this.latest(q, eq(groceryItems.rootItemId, itemId));
      if (!version) return yield* new KitchenAccessError({ message: "The item was not stored." });
      return version;
    });
  }

  private tag(tx: Transaction, versionId: number, storeIds: ReadonlyArray<number>) {
    const unique = [...new Set(storeIds)];
    return unique.length === 0
      ? Effect.void
      : Effect.asVoid(
          tx.insert(itemStores).values(unique.map((storeId) => ({ versionId, storeId }))),
        );
  }

  /** A version as its history shows it, with its stores by name. */
  toVersionRecord(version: Version, storeNames: ReadonlyMap<number, string>) {
    const { row } = version;
    return new ItemVersionRecord({
      version: row.version,
      deleted: row.deleted,
      name: version.name,
      ...optional("quantity", row.quantity),
      ...optional("note", row.note),
      ...optional("photoId", row.photoId),
      state: stateCodes[row.stateId] ?? "to_get",
      stores: version.storeIds
        .map((id) => new StoreRecord({ id, name: storeNames.get(id) ?? "?" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      ...optional("notFoundAt", row.notFoundAt && fromDate(row.notFoundAt)),
      ...optional(
        "notFoundStore",
        row.notFoundStoreId === null ? undefined : storeNames.get(row.notFoundStoreId),
      ),
      ...optional("wrongReason", row.wrongReason),
      updatedAt: fromDate(row.updatedAt),
      ...optional("updatedBy", row.updatedBy),
    });
  }

  storeNames(q: Query) {
    return Effect.map(
      (q as Database).select().from(stores),
      (rows) => new Map(rows.map((row) => [row.id, row.name])),
    );
  }
}
