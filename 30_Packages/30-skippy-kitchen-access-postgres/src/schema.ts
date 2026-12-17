import {
  type AnyPgColumn,
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

/**
 * Every table KitchenAccess owns is in this schema. Its tables refer to UserAccess's members (in
 * `user`), which migrates first; nothing in `user` refers back.
 */
export const kitchen = pgSchema("kitchen");

/** UserAccess's members, as far as the foreign keys here need them. */
const members = pgSchema("user").table("members", { id: bigint({ mode: "number" }).primaryKey() });

const audit = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: bigint("created_by", { mode: "number" }).references(() => members.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: bigint("updated_by", { mode: "number" }).references(() => members.id),
};

/** Each thing that can be bought, named once; matched by `name_key` (case and plurals ignored). */
export const products = kitchen.table("products", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  nameKey: text("name_key").notNull().unique(),
  ...audit,
});

/** The stores (FR-14). */
export const stores = kitchen.table("stores", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull().unique(),
  ...audit,
});

/** Lookup: to_get, in_cart, bought; seeded by a migration. */
export const itemStates = kitchen.table("item_states", {
  id: smallint().primaryKey(),
  code: text().notNull().unique(),
});

/** Lookup: up, down; seeded by a migration. */
export const thumbs = kitchen.table("thumbs", {
  id: smallint().primaryKey(),
  code: text().notNull().unique(),
});

/** Each uploaded photo, once: its key in the bucket. Never deleted. */
export const photos = kitchen.table("photos", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  storageKey: text("storage_key").notNull().unique(),
  contentType: text("content_type").notNull(),
  ...audit,
});

/**
 * Every version of every grocery item, append-only, like calendar.calendar_events: an item is a
 * chain of versions, its root (version 1, whose id is the item's id) and each one after it.
 */
export const groceryItems = kitchen.table(
  "grocery_items",
  {
    // By default, not always: a root's id is reserved with nextval, then inserted.
    id: bigint({ mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),
    rootItemId: bigint("root_item_id", { mode: "number" })
      .notNull()
      .references((): AnyPgColumn => groceryItems.id),
    version: integer().notNull(),
    previousId: bigint("previous_id", { mode: "number" })
      .unique()
      .references((): AnyPgColumn => groceryItems.id),
    deleted: boolean().notNull(),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id),
    quantity: text(),
    note: text(),
    photoId: bigint("photo_id", { mode: "number" }).references(() => photos.id),
    stateId: smallint("state_id")
      .notNull()
      .references(() => itemStates.id),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    notFoundAt: timestamp("not_found_at", { withTimezone: true }),
    notFoundStoreId: bigint("not_found_store_id", { mode: "number" }).references(() => stores.id),
    wrongReason: text("wrong_reason"),
    ...audit,
  },
  (table) => [
    unique("grocery_items_root_version").on(table.rootItemId, table.version),
    unique("grocery_items_id_root").on(table.id, table.rootItemId),
    // A version can only follow a version of the same item.
    foreignKey({
      name: "grocery_items_previous_same_item",
      columns: [table.previousId, table.rootItemId],
      foreignColumns: [table.id, table.rootItemId],
    }),
    index("grocery_items_latest").on(table.rootItemId, table.version.desc()),
    index("grocery_items_state_product").on(table.stateId, table.productId),
  ],
);

/** Each item version's store tags. */
export const itemStores = kitchen.table(
  "item_stores",
  {
    versionId: bigint("version_id", { mode: "number" })
      .notNull()
      .references(() => groceryItems.id),
    storeId: bigint("store_id", { mode: "number" })
      .notNull()
      .references(() => stores.id),
  },
  (table) => [primaryKey({ columns: [table.versionId, table.storeId] })],
);

/** Anything eaten at a meal, with a recipe or as plain words, named once. */
export const dishes = kitchen.table("dishes", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  nameKey: text("name_key").notNull().unique(),
  ...audit,
});

/** A dish's recipe, shaped on schema.org Recipe: at most one per dish. */
export const recipes = kitchen.table("recipes", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  dishId: bigint("dish_id", { mode: "number" })
    .notNull()
    .unique()
    .references(() => dishes.id),
  url: text(),
  citation: text(),
  ...audit,
});

/** Photos of the recipe itself, such as cookbook pages, in order. */
export const recipePhotos = kitchen.table(
  "recipe_photos",
  {
    recipeId: bigint("recipe_id", { mode: "number" })
      .notNull()
      .references(() => recipes.id),
    position: integer().notNull(),
    photoId: bigint("photo_id", { mode: "number" })
      .notNull()
      .references(() => photos.id),
  },
  (table) => [primaryKey({ columns: [table.recipeId, table.position] })],
);

/** The units an ingredient is measured in (FR-26, 42): seeded with the common ones; managers add more. */
export const units = kitchen.table("units", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull().unique(),
  ...audit,
});

/** schema.org HowToSection: a part of a recipe, with its ingredients and steps; one unnamed section when not grouped. */
export const recipeSections = kitchen.table(
  "recipe_sections",
  {
    recipeId: bigint("recipe_id", { mode: "number" })
      .notNull()
      .references(() => recipes.id),
    position: integer().notNull(),
    name: text(),
  },
  (table) => [primaryKey({ columns: [table.recipeId, table.position] })],
);

/** schema.org recipeIngredient: a product, and a quantity in a unit, in order within its section. */
export const recipeIngredients = kitchen.table(
  "recipe_ingredients",
  {
    recipeId: bigint("recipe_id", { mode: "number" })
      .notNull()
      .references(() => recipes.id),
    section: integer().notNull().default(0),
    position: integer().notNull(),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id),
    quantity: numeric({ mode: "number" }),
    unitId: bigint("unit_id", { mode: "number" }).references(() => units.id),
  },
  (table) => [
    primaryKey({ columns: [table.recipeId, table.section, table.position] }),
    foreignKey({
      name: "recipe_ingredients_section",
      columns: [table.recipeId, table.section],
      foreignColumns: [recipeSections.recipeId, recipeSections.position],
    }),
  ],
);

/** schema.org HowToStep, in order within its section. */
export const recipeSteps = kitchen.table(
  "recipe_steps",
  {
    recipeId: bigint("recipe_id", { mode: "number" })
      .notNull()
      .references(() => recipes.id),
    section: integer().notNull(),
    position: integer().notNull(),
    text: text().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.recipeId, table.section, table.position] }),
    foreignKey({
      name: "recipe_steps_section",
      columns: [table.recipeId, table.section],
      foreignColumns: [recipeSections.recipeId, recipeSections.position],
    }),
  ],
);

/** One review per member per recipe. */
export const recipeReviews = kitchen.table(
  "recipe_reviews",
  {
    recipeId: bigint("recipe_id", { mode: "number" })
      .notNull()
      .references(() => recipes.id),
    memberId: bigint("member_id", { mode: "number" })
      .notNull()
      .references(() => members.id),
    thumbId: smallint("thumb_id")
      .notNull()
      .references(() => thumbs.id),
    comment: text(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.recipeId, table.memberId] })],
);

/** A planned meal: a day, and a name (none for the day's dinner). */
export const meals = kitchen.table(
  "meals",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    day: date({ mode: "string" }).notNull(),
    name: text(),
    ...audit,
  },
  (table) => [index("meals_day").on(table.day)],
);

/** A meal's dishes, in order. */
export const mealDishes = kitchen.table(
  "meal_dishes",
  {
    mealId: bigint("meal_id", { mode: "number" })
      .notNull()
      .references(() => meals.id),
    position: integer().notNull(),
    dishId: bigint("dish_id", { mode: "number" })
      .notNull()
      .references(() => dishes.id),
  },
  (table) => [primaryKey({ columns: [table.mealId, table.position] })],
);

/** Waiting meal suggestions only: deleted when accepted, dismissed or withdrawn. */
export const mealSuggestions = kitchen.table("meal_suggestions", {
  id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  dishId: bigint("dish_id", { mode: "number" })
    .notNull()
    .references(() => dishes.id),
  day: date({ mode: "string" }),
  note: text(),
  ...audit,
});
