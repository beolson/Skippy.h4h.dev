import { ResourceAccess } from "@h4hkit/service-ifx";
import { type DateTime, type Effect, type Option, Schema } from "effect";

/** A calendar day, `YYYY-MM-DD`, in the household's own time. */
export const LocalDate = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/));
export type LocalDate = typeof LocalDate.Type;

/** An item's state, the codes of the `item_states` lookup. */
export const ItemState = Schema.Literals(["to_get", "in_cart", "bought"]);
export type ItemState = typeof ItemState.Type;

/** A review's verdict, the codes of the `thumbs` lookup. */
export const Thumb = Schema.Literals(["up", "down"]);
export type Thumb = typeof Thumb.Type;

/** The kitchen's storage failed. `message` says what; `cause` is for logs and traces. */
export class KitchenAccessError extends Schema.TaggedError<KitchenAccessError>()(
  "KitchenAccessError",
  { message: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {}

// Photos ---------------------------------------------------------------------------------------

/** A photo being uploaded. */
export class PhotoUploadRecord extends Schema.Class<PhotoUploadRecord>("PhotoUploadRecord")({
  contentType: Schema.String,
  bytes: Schema.Uint8Array,
}) {}

export class PhotoRecord extends Schema.Class<PhotoRecord>("PhotoRecord")({
  id: Schema.Int,
  contentType: Schema.String,
  bytes: Schema.Uint8Array,
}) {}

// Groceries ------------------------------------------------------------------------------------

export class StoreRecord extends Schema.Class<StoreRecord>("StoreRecord")({
  id: Schema.Int,
  name: Schema.String,
}) {}

/** What an item is to be. Its photo is a new upload, or one it already has (`photoId`), or none. */
export class ItemDraftRecord extends Schema.Class<ItemDraftRecord>("ItemDraftRecord")({
  name: Schema.String,
  quantity: Schema.optional(Schema.String),
  note: Schema.optional(Schema.String),
  storeIds: Schema.Array(Schema.Int),
  photoId: Schema.optional(Schema.Int),
  upload: Schema.optional(PhotoUploadRecord),
}) {}

/** An item as it is now: its latest version. */
export class ItemRecord extends Schema.Class<ItemRecord>("ItemRecord")({
  id: Schema.Int,
  version: Schema.Int,
  productId: Schema.Int,
  name: Schema.String,
  quantity: Schema.optional(Schema.String),
  note: Schema.optional(Schema.String),
  photoId: Schema.optional(Schema.Int),
  /** In the cart for over 24 hours reads as bought (FR-24). */
  state: ItemState,
  storeIds: Schema.Array(Schema.Int),
  checkedAt: Schema.optional(Schema.DateTimeUtc),
  notFoundAt: Schema.optional(Schema.DateTimeUtc),
  notFoundStoreId: Schema.optional(Schema.Int),
  wrongReason: Schema.optional(Schema.String),
  createdAt: Schema.DateTimeUtc,
  createdBy: Schema.optional(Schema.Int),
  updatedAt: Schema.DateTimeUtc,
  updatedBy: Schema.optional(Schema.Int),
}) {}

/** One stored version of an item, for its history. */
export class ItemVersionRecord extends Schema.Class<ItemVersionRecord>("ItemVersionRecord")({
  version: Schema.Int,
  deleted: Schema.Boolean,
  name: Schema.String,
  quantity: Schema.optional(Schema.String),
  note: Schema.optional(Schema.String),
  photoId: Schema.optional(Schema.Int),
  /** As stored: an in-cart version stays in the cart here. */
  state: ItemState,
  stores: Schema.Array(StoreRecord),
  notFoundAt: Schema.optional(Schema.DateTimeUtc),
  notFoundStore: Schema.optional(Schema.String),
  wrongReason: Schema.optional(Schema.String),
  updatedAt: Schema.DateTimeUtc,
  updatedBy: Schema.optional(Schema.Int),
}) {}

/**
 * A name is taken: an item of the same product is already on the list (`existing`), or a store,
 * recipe or unit already has the name.
 */
export class DuplicateName extends Schema.TaggedError<DuplicateName>()("DuplicateName", {
  name: Schema.String,
  existing: Schema.optional(ItemRecord),
}) {}

// Recipes --------------------------------------------------------------------------------------

/** A unit an ingredient is measured in, such as cup or tbsp. */
export class UnitRecord extends Schema.Class<UnitRecord>("UnitRecord")({
  id: Schema.Int,
  name: Schema.String,
}) {}

export class IngredientRecord extends Schema.Class<IngredientRecord>("IngredientRecord")({
  productId: Schema.Int,
  name: Schema.String,
  quantity: Schema.optional(Schema.Number),
  unit: Schema.optional(UnitRecord),
}) {}

export class ReviewRecord extends Schema.Class<ReviewRecord>("ReviewRecord")({
  thumb: Thumb,
  comment: Schema.optional(Schema.String),
}) {}

export class MemberReviewRecord extends Schema.Class<MemberReviewRecord>("MemberReviewRecord")({
  memberId: Schema.Int,
  thumb: Thumb,
  comment: Schema.optional(Schema.String),
  reviewedAt: Schema.DateTimeUtc,
}) {}

/** A planned meal that uses a recipe, from a given day on. */
export class MealUseRecord extends Schema.Class<MealUseRecord>("MealUseRecord")({
  mealId: Schema.Int,
  day: LocalDate,
  name: Schema.optional(Schema.String),
}) {}

/** A photo of the recipe: one it already has, or a new upload. */
export class RecipePhotoDraftRecord extends Schema.Class<RecipePhotoDraftRecord>(
  "RecipePhotoDraftRecord",
)({
  photoId: Schema.optional(Schema.Int),
  upload: Schema.optional(PhotoUploadRecord),
}) {}

export class IngredientDraftRecord extends Schema.Class<IngredientDraftRecord>(
  "IngredientDraftRecord",
)({
  name: Schema.String,
  quantity: Schema.optional(Schema.Number),
  unitId: Schema.optional(Schema.Int),
}) {}

/** schema.org HowToSection: a part of a recipe, such as "For the sauce", with its ingredients and steps. */
export class SectionRecord extends Schema.Class<SectionRecord>("SectionRecord")({
  name: Schema.optional(Schema.String),
  ingredients: Schema.Array(IngredientRecord),
  steps: Schema.Array(Schema.String),
}) {}

export class SectionDraftRecord extends Schema.Class<SectionDraftRecord>("SectionDraftRecord")({
  name: Schema.optional(Schema.String),
  ingredients: Schema.Array(IngredientDraftRecord),
  steps: Schema.Array(Schema.String),
}) {}

/** A recipe as it is to be; one unnamed section when it isn't grouped into parts. */
export class RecipeDraftRecord extends Schema.Class<RecipeDraftRecord>("RecipeDraftRecord")({
  name: Schema.String,
  url: Schema.optional(Schema.String),
  citation: Schema.optional(Schema.String),
  photos: Schema.Array(RecipePhotoDraftRecord),
  sections: Schema.Array(SectionDraftRecord),
}) {}

export class RecipeSummaryRecord extends Schema.Class<RecipeSummaryRecord>("RecipeSummaryRecord")({
  id: Schema.Int,
  name: Schema.String,
  up: Schema.Int,
  down: Schema.Int,
  /** It has ingredients or steps, not only a name and where to find it. */
  filledIn: Schema.Boolean,
  createdBy: Schema.optional(Schema.Int),
}) {}

export class RecipeRecord extends Schema.Class<RecipeRecord>("RecipeRecord")({
  id: Schema.Int,
  dishId: Schema.Int,
  name: Schema.String,
  url: Schema.optional(Schema.String),
  citation: Schema.optional(Schema.String),
  photoIds: Schema.Array(Schema.Int),
  sections: Schema.Array(SectionRecord),
  reviews: Schema.Array(MemberReviewRecord),
  /** Planned meals from the given day on that use it. */
  upcoming: Schema.Array(MealUseRecord),
  createdAt: Schema.DateTimeUtc,
  createdBy: Schema.optional(Schema.Int),
  updatedAt: Schema.DateTimeUtc,
  updatedBy: Schema.optional(Schema.Int),
}) {}

// Meals ----------------------------------------------------------------------------------------

/** A dish of a meal: a recipe, or plain words such as "Leftovers". */
export class DishDraftRecord extends Schema.Class<DishDraftRecord>("DishDraftRecord")({
  recipeId: Schema.optional(Schema.Int),
  words: Schema.optional(Schema.String),
}) {}

export class DishRecord extends Schema.Class<DishRecord>("DishRecord")({
  dishId: Schema.Int,
  name: Schema.String,
  recipeId: Schema.optional(Schema.Int),
}) {}

export class MealDraftRecord extends Schema.Class<MealDraftRecord>("MealDraftRecord")({
  day: LocalDate,
  /** None for the day's dinner. */
  name: Schema.optional(Schema.String),
  dishes: Schema.Array(DishDraftRecord),
}) {}

export class MealRecord extends Schema.Class<MealRecord>("MealRecord")({
  id: Schema.Int,
  day: LocalDate,
  name: Schema.optional(Schema.String),
  dishes: Schema.Array(DishRecord),
}) {}

export class UpcomingDishRecord extends Schema.Class<UpcomingDishRecord>("UpcomingDishRecord")({
  name: Schema.String,
  ingredients: Schema.Array(IngredientRecord),
}) {}

/** A meal from today on, with its recipes' ingredients by product. */
export class UpcomingMealRecord extends Schema.Class<UpcomingMealRecord>("UpcomingMealRecord")({
  mealId: Schema.Int,
  day: LocalDate,
  name: Schema.optional(Schema.String),
  dishes: Schema.Array(UpcomingDishRecord),
}) {}

export class SuggestionDraftRecord extends Schema.Class<SuggestionDraftRecord>(
  "SuggestionDraftRecord",
)({
  dish: DishDraftRecord,
  day: Schema.optional(LocalDate),
  note: Schema.optional(Schema.String),
}) {}

export class SuggestionRecord extends Schema.Class<SuggestionRecord>("SuggestionRecord")({
  id: Schema.Int,
  dish: DishRecord,
  day: Schema.optional(LocalDate),
  note: Schema.optional(Schema.String),
  createdAt: Schema.DateTimeUtc,
  createdBy: Schema.optional(Schema.Int),
}) {}

// Services -------------------------------------------------------------------------------------

/**
 * The grocery list, its history and the stores; migrates the kitchen schema. An item in the cart
 * for over 24 hours reads as bought (FR-24), checking off twice changes nothing (FR-21), and a
 * name resolves to one product, ignoring case and plurals (FR-4).
 */
export class KitchenAccessGroceries extends ResourceAccess.Contract<
  KitchenAccessGroceries,
  {
    /** Migrates every kitchen table. */
    migrate(): Effect.Effect<void, KitchenAccessError>;
    /** Items to get, and in the cart for under 24 hours, oldest first. */
    list(): Effect.Effect<ReadonlyArray<ItemRecord>, KitchenAccessError>;
    get(itemId: number): Effect.Effect<Option.Option<ItemRecord>, KitchenAccessError>;
    add(
      actorId: number,
      draft: ItemDraftRecord,
      duplicate: "refuse" | "allow",
    ): Effect.Effect<ItemRecord, KitchenAccessError | DuplicateName>;
    update(
      actorId: number,
      itemId: number,
      draft: ItemDraftRecord,
    ): Effect.Effect<Option.Option<ItemRecord>, KitchenAccessError>;
    remove(actorId: number, itemId: number): Effect.Effect<boolean, KitchenAccessError>;
    /** Adds a new item to get with another's details, pointing to the same photo. */
    copy(
      actorId: number,
      itemId: number,
    ): Effect.Effect<Option.Option<ItemRecord>, KitchenAccessError>;
    /** The most-bought products since a time, each as its latest purchase, most bought first. */
    staples(
      since: DateTime.Utc,
      limit: number,
    ): Effect.Effect<ReadonlyArray<ItemRecord>, KitchenAccessError>;
    checkOff(
      actorId: number,
      itemId: number,
    ): Effect.Effect<Option.Option<ItemRecord>, KitchenAccessError>;
    uncheck(
      actorId: number,
      itemId: number,
    ): Effect.Effect<Option.Option<ItemRecord>, KitchenAccessError>;
    markNotFound(
      actorId: number,
      itemId: number,
      storeId: Option.Option<number>,
    ): Effect.Effect<Option.Option<ItemRecord>, KitchenAccessError>;
    clearNotFound(
      actorId: number,
      itemId: number,
    ): Effect.Effect<Option.Option<ItemRecord>, KitchenAccessError>;
    /** Makes the items in the cart bought; others are left as they are. */
    confirm(
      actorId: number,
      itemIds: ReadonlyArray<number>,
    ): Effect.Effect<void, KitchenAccessError>;
    markWrong(
      actorId: number,
      itemId: number,
      reason: string,
    ): Effect.Effect<Option.Option<ItemRecord>, KitchenAccessError>;
    /** Every version of an item, oldest first; empty when there is no such item. */
    history(itemId: number): Effect.Effect<ReadonlyArray<ItemVersionRecord>, KitchenAccessError>;
    /** Any kitchen photo, an item's or a recipe's. */
    photo(photoId: number): Effect.Effect<Option.Option<PhotoRecord>, KitchenAccessError>;
    stores(): Effect.Effect<ReadonlyArray<StoreRecord>, KitchenAccessError>;
    addStore(
      actorId: number,
      name: string,
    ): Effect.Effect<StoreRecord, KitchenAccessError | DuplicateName>;
    renameStore(
      actorId: number,
      storeId: number,
      name: string,
    ): Effect.Effect<Option.Option<StoreRecord>, KitchenAccessError | DuplicateName>;
    /** Removes a store and takes its tag off every item; the items stay. */
    removeStore(actorId: number, storeId: number): Effect.Effect<boolean, KitchenAccessError>;
  }
>()("@h4hkit/skippy-kitchen-access-contract/kitchen-access/groceries") {}

/**
 * Recipes, their ingredients, steps, photos and reviews, and the units ingredients are measured in.
 * Removing a recipe leaves its dish, so
 * meals that used it keep its name (FR-31). A dish has at most one recipe, so two recipes can't
 * share a name.
 */
export class KitchenAccessRecipes extends ResourceAccess.Contract<
  KitchenAccessRecipes,
  {
    /** Recipes whose name contains `name`, ignoring case; all of them for an empty one. */
    find(name: string): Effect.Effect<ReadonlyArray<RecipeSummaryRecord>, KitchenAccessError>;
    get(
      recipeId: number,
      today: LocalDate,
    ): Effect.Effect<Option.Option<RecipeRecord>, KitchenAccessError>;
    add(
      actorId: number,
      draft: RecipeDraftRecord,
    ): Effect.Effect<RecipeRecord, KitchenAccessError | DuplicateName>;
    update(
      actorId: number,
      recipeId: number,
      draft: RecipeDraftRecord,
    ): Effect.Effect<Option.Option<RecipeRecord>, KitchenAccessError | DuplicateName>;
    remove(actorId: number, recipeId: number): Effect.Effect<boolean, KitchenAccessError>;
    review(
      actorId: number,
      recipeId: number,
      review: ReviewRecord,
    ): Effect.Effect<Option.Option<RecipeRecord>, KitchenAccessError>;
    removeReview(
      actorId: number,
      recipeId: number,
    ): Effect.Effect<Option.Option<RecipeRecord>, KitchenAccessError>;
    /** By name. */
    units(): Effect.Effect<ReadonlyArray<UnitRecord>, KitchenAccessError>;
    addUnit(
      actorId: number,
      name: string,
    ): Effect.Effect<UnitRecord, KitchenAccessError | DuplicateName>;
  }
>()("@h4hkit/skippy-kitchen-access-contract/kitchen-access/recipes") {}

/** The meal plan and members' waiting meal suggestions. */
export class KitchenAccessMeals extends ResourceAccess.Contract<
  KitchenAccessMeals,
  {
    /** Meals from `from` to `to`, both included, by day. */
    list(
      from: LocalDate,
      to: LocalDate,
    ): Effect.Effect<ReadonlyArray<MealRecord>, KitchenAccessError>;
    upcoming(
      today: LocalDate,
    ): Effect.Effect<ReadonlyArray<UpcomingMealRecord>, KitchenAccessError>;
    add(actorId: number, draft: MealDraftRecord): Effect.Effect<MealRecord, KitchenAccessError>;
    update(
      actorId: number,
      mealId: number,
      draft: MealDraftRecord,
    ): Effect.Effect<Option.Option<MealRecord>, KitchenAccessError>;
    remove(actorId: number, mealId: number): Effect.Effect<boolean, KitchenAccessError>;
    suggestions(): Effect.Effect<ReadonlyArray<SuggestionRecord>, KitchenAccessError>;
    suggest(
      actorId: number,
      draft: SuggestionDraftRecord,
    ): Effect.Effect<SuggestionRecord, KitchenAccessError>;
    /** Adds the meal and deletes the suggestion, in one transaction. None if it isn't waiting. */
    accept(
      actorId: number,
      suggestionId: number,
      draft: MealDraftRecord,
    ): Effect.Effect<Option.Option<MealRecord>, KitchenAccessError>;
    /** A suggestion stops waiting by being deleted: withdrawn or dismissed. */
    closeSuggestion(suggestionId: number): Effect.Effect<boolean, KitchenAccessError>;
  }
>()("@h4hkit/skippy-kitchen-access-contract/kitchen-access/meals") {}
