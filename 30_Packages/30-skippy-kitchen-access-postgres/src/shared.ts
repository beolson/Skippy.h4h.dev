/**
 * What the kitchen module's services share: errors, names, and the store of products, dishes and
 * photos. Private to the package.
 */
import {
  DuplicateName,
  KitchenAccessError,
  type PhotoUploadRecord,
  IngredientRecord,
  UnitRecord,
} from "@h4hkit/skippy-kitchen-access-contract";
import { StoredObject, type StorageUtility } from "@h4hkit/skippy-storage-utility-contract";
import { eq, sql } from "drizzle-orm";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { DateTime, Effect, Schedule } from "effect";
import { dishes, photos, products } from "./schema";

export type Database = EffectPgDatabase;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Query = Database | Transaction;
export type Storage = StorageUtility["Service"];

type Known = KitchenAccessError | DuplicateName;
const isKnown = (error: unknown): error is Known =>
  error instanceof KitchenAccessError || error instanceof DuplicateName;

/** Turns whatever failed below into a `KitchenAccessError`, keeping its reason; ours pass through. */
export const failing =
  (message: string) =>
  <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, Extract<E, Known> | KitchenAccessError, R> =>
    Effect.mapError(effect, (error) =>
      isKnown(error)
        ? (error as Extract<E, Known>)
        : new KitchenAccessError({ message: `${message} ${reasonOf(error)}`.trim(), cause: error }),
    );

const reasonOf = (error: unknown) =>
  error && typeof error === "object" && "message" in error && typeof error.message === "string"
    ? `(${error.message})`
    : "";

/**
 * A unique key was broken: two changes from the same version, or a name already taken. The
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

/** Text with surrounding blanks trimmed and runs of space made one; undefined when empty. */
export const tidy = (text: string | undefined | null): string | undefined => {
  const result = text?.trim().replace(/\s+/g, " ");
  return result ? result : undefined;
};

const singular = (word: string): string => {
  if (word.length <= 3) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.endsWith("ie")) return `${word.slice(0, -2)}y`; // "cookie" and "cookies" meet
  if (/(ch|sh|x|z|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("oes")) return word.slice(0, -2);
  if (word.endsWith("s") && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
};

/**
 * A name as it is matched: lower case, single spaces, the last word singular. "Onions" and "onion"
 * are one product; "Leftovers" is one dish however it is typed (FR-4).
 */
export const nameKey = (name: string): string => {
  const words = (tidy(name) ?? "").toLowerCase().split(" ");
  const last = words.pop() ?? "";
  return [...words, singular(last)].join(" ");
};

export const toDate = DateTime.toDateUtc;
export const fromDate = DateTime.fromDateUnsafe;
export const optional = <K extends string, A>(key: K, value: A | null | undefined) =>
  (value === null || value === undefined ? {} : { [key]: value }) as { [P in K]?: A };

export const now = Effect.map(DateTime.now, toDate);

/**
 * The kitchen's storage, shared by the module's services: the database, the photos, and the
 * products and dishes that several of them name.
 */
export class KitchenStore {
  constructor(readonly db: Database) {}

  /** The product for a name, made the first time the name is used; its first spelling is kept. */
  product(q: Query, name: string, actorId: number, at: Date) {
    return this.named(q, products, name, actorId, at);
  }

  /** The dish for a name, made the first time the name is used. */
  dish(q: Query, name: string, actorId: number, at: Date) {
    return this.named(q, dishes, name, actorId, at);
  }

  private named(
    q: Query,
    table: typeof products | typeof dishes,
    name: string,
    actorId: number,
    at: Date,
  ) {
    return Effect.gen(function* () {
      const shown = tidy(name) ?? name;
      const key = nameKey(shown);
      yield* (q as Database)
        .insert(table)
        .values({
          name: shown,
          nameKey: key,
          createdAt: at,
          createdBy: actorId,
          updatedAt: at,
          updatedBy: actorId,
        })
        .onConflictDoNothing({ target: table.nameKey });
      const [row] = yield* (q as Database).select().from(table).where(eq(table.nameKey, key));
      if (!row) return yield* new KitchenAccessError({ message: `"${shown}" was not stored.` });
      return row;
    });
  }

  /** Puts an uploaded photo in the bucket and records it; its id. */
  upload(storage: Storage, upload: PhotoUploadRecord, actorId: number) {
    return Effect.gen({ self: this }, function* () {
      const key = `kitchen/photos/${crypto.randomUUID()}`;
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
      if (!row) return yield* new KitchenAccessError({ message: "The photo was not recorded." });
      return row.id;
    });
  }

  /** Reserves an id in a table's identity sequence. */
  reserve(tx: Transaction, table: string) {
    return Effect.gen(function* () {
      const [reserved] = yield* tx.execute<{ id: string | number }>(
        sql`select nextval(pg_get_serial_sequence(${table}, 'id')) as id`,
        "objects",
      );
      return Number(reserved?.id);
    });
  }
}

/** An ingredient as read, its unit joined. */
export const toIngredient = (each: {
  productId: number;
  name: string;
  quantity: number | null;
  unitId: number | null;
  unit: string | null;
}) =>
  new IngredientRecord({
    productId: each.productId,
    name: each.name,
    ...optional("quantity", each.quantity),
    ...(each.unitId === null || each.unit === null
      ? {}
      : { unit: new UnitRecord({ id: each.unitId, name: each.unit }) }),
  });
