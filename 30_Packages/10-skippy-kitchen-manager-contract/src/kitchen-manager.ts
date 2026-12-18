import { Manager } from "@h4hkit/service-ifx";
import { type Effect, type Option, Schema } from "effect";

/** A calendar day, `YYYY-MM-DD`. */
export const LocalDate = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/));
export type LocalDate = typeof LocalDate.Type;

const Name = Schema.String.check(Schema.isMaxLength(200));
const Text = Schema.String.check(Schema.isMaxLength(2000));

/** Why a change was refused: not allowed for this member, or not valid. `message` is fit to show. */
const Refusal = Schema.Literals(["forbidden", "invalid", "duplicate"]);

// The grocery list -------------------------------------------------------------------------------

/** To get until checked off, in the cart until checked at home, then bought. */
export const ItemState = Schema.Literals(["to_get", "in_cart", "bought"]);
export type ItemState = typeof ItemState.Type;

export class Store extends Schema.Class<Store>("Store")({
  id: Schema.Int,
  name: Schema.String,
}) {}

/** A photo being uploaded: an image, at most 10 MB. */
export class PhotoUpload extends Schema.Class<PhotoUpload>("PhotoUpload")({
  contentType: Schema.String,
  bytes: Schema.Uint8Array,
}) {}

export class Photo extends Schema.Class<Photo>("Photo")({
  contentType: Schema.String,
  bytes: Schema.Uint8Array,
}) {}

/** What an item is to be. Its photo: a new upload, the one it has (`photoId`), or none. */
export class ItemDraft extends Schema.Class<ItemDraft>("ItemDraft")({
  name: Name,
  quantity: Schema.optional(Name),
  note: Schema.optional(Text),
  storeIds: Schema.Array(Schema.Int),
  photoId: Schema.optional(Schema.Int),
  upload: Schema.optional(PhotoUpload),
}) {}

export class GroceryItem extends Schema.Class<GroceryItem>("GroceryItem")({
  id: Schema.Int,
  version: Schema.Int,
  name: Schema.String,
  quantity: Schema.optional(Schema.String),
  note: Schema.optional(Schema.String),
  photoId: Schema.optional(Schema.Int),
  state: ItemState,
  storeIds: Schema.Array(Schema.Int),
  checkedAt: Schema.optional(Schema.DateTimeUtc),
  /** Marked couldn't find: when, and at which store (FR-18). */
  notFoundAt: Schema.optional(Schema.DateTimeUtc),
  notFoundStoreId: Schema.optional(Schema.Int),
  /** "Wrong one last time", until it is next checked off (FR-23). */
  wrongReason: Schema.optional(Schema.String),
  addedAt: Schema.DateTimeUtc,
  addedBy: Schema.optional(Schema.Int),
}) {}

export class GroceryList extends Schema.Class<GroceryList>("GroceryList")({
  /** To get and in the cart, oldest first. */
  items: Schema.Array(GroceryItem),
  stores: Schema.Array(Store),
}) {}

/** One of the items bought most often, as last bought; `onList` when it is already there. */
export class StapleSuggestion extends Schema.Class<StapleSuggestion>("StapleSuggestion")({
  item: GroceryItem,
  onList: Schema.Boolean,
}) {}

/** One upcoming meal's need for an ingredient: "1 for Tacos (Tue)". */
export class IngredientNeed extends Schema.Class<IngredientNeed>("IngredientNeed")({
  quantity: Schema.optional(Schema.String),
  dish: Schema.String,
  day: LocalDate,
  meal: Schema.optional(Schema.String),
}) {}

/** An ingredient of the upcoming meals, offered once with each need (FR-11). */
export class IngredientSuggestion extends Schema.Class<IngredientSuggestion>(
  "IngredientSuggestion",
)({
  name: Schema.String,
  needs: Schema.Array(IngredientNeed),
  onList: Schema.Boolean,
}) {}

export class Suggestions extends Schema.Class<Suggestions>("Suggestions")({
  staples: Schema.Array(StapleSuggestion),
  ingredients: Schema.Array(IngredientSuggestion),
}) {}

/** What an item's change was, named by comparing it with the version before. */
export const ChangeKind = Schema.Literals([
  "added",
  "edited",
  "checked-off",
  "unchecked",
  "not-found",
  "found",
  "wrong",
  "confirmed",
  "removed",
]);
export type ChangeKind = typeof ChangeKind.Type;

export class FieldChange extends Schema.Class<FieldChange>("FieldChange")({
  field: Schema.Literals(["name", "quantity", "note", "photo", "stores"]),
  before: Schema.optional(Schema.String),
  after: Schema.optional(Schema.String),
}) {}

export class ItemChange extends Schema.Class<ItemChange>("ItemChange")({
  version: Schema.Int,
  kind: ChangeKind,
  /** For an edit, what changed. */
  fields: Schema.Array(FieldChange),
  /** The store, for couldn't find; the reason, for wrong one. */
  detail: Schema.optional(Schema.String),
  at: Schema.DateTimeUtc,
  by: Schema.optional(Schema.Int),
}) {}

/** An item of that name is already on the list: the member can leave it, add another, or change it. */
export class DuplicateItem extends Schema.TaggedError<DuplicateItem>()("DuplicateItem", {
  existing: GroceryItem,
  message: Schema.String,
}) {}

export class ItemRejected extends Schema.TaggedError<ItemRejected>()("ItemRejected", {
  reason: Refusal,
  message: Schema.String,
}) {}

export class ItemNotFound extends Schema.TaggedError<ItemNotFound>()("ItemNotFound", {
  id: Schema.Int,
  message: Schema.String,
}) {}

/**
 * The household's grocery list, driven by members in the web app: adding, suggested items,
 * shopping, checking at home, an item's history and photos.
 */
export class KitchenManagerList extends Manager.Contract<
  KitchenManagerList,
  {
    list(): Effect.Effect<GroceryList>;
    /** With `duplicate` "refuse", a name already on the list fails with `DuplicateItem`. */
    add(
      actorId: number,
      draft: ItemDraft,
      duplicate: "refuse" | "allow",
    ): Effect.Effect<GroceryItem, DuplicateItem | ItemRejected>;
    /** A member's own items; any, for a manager (FR-5). */
    update(
      actorId: number,
      itemId: number,
      draft: ItemDraft,
    ): Effect.Effect<GroceryItem, ItemNotFound | ItemRejected>;
    remove(actorId: number, itemId: number): Effect.Effect<void, ItemNotFound | ItemRejected>;
    /** Staples and the upcoming meals' ingredients, afresh each time (FR-8–13). */
    suggest(today: LocalDate): Effect.Effect<Suggestions>;
    /** Adds a staple in one step, as it was last bought (FR-9). */
    addStaple(actorId: number, boughtItemId: number): Effect.Effect<GroceryItem, ItemNotFound>;
    checkOff(actorId: number, itemId: number): Effect.Effect<GroceryItem, ItemNotFound>;
    uncheck(actorId: number, itemId: number): Effect.Effect<GroceryItem, ItemNotFound>;
    markNotFound(
      actorId: number,
      itemId: number,
      storeId: Option.Option<number>,
    ): Effect.Effect<GroceryItem, ItemNotFound>;
    clearNotFound(actorId: number, itemId: number): Effect.Effect<GroceryItem, ItemNotFound>;
    /** Confirms items in the cart as right: one, or all (FR-22). */
    confirm(actorId: number, itemIds: ReadonlyArray<number>): Effect.Effect<void>;
    markWrong(
      actorId: number,
      itemId: number,
      reason: string,
    ): Effect.Effect<GroceryItem, ItemNotFound | ItemRejected>;
    /** Each change to the item, newest first (FR-41). */
    history(itemId: number): Effect.Effect<ReadonlyArray<ItemChange>, ItemNotFound>;
    /** An item's or a recipe's photo. */
    photo(photoId: number): Effect.Effect<Option.Option<Photo>>;
  }
>()("@h4hkit/skippy-kitchen-manager-contract/kitchen-manager/list") {}

// Stores ---------------------------------------------------------------------------------------

export class StoreRejected extends Schema.TaggedError<StoreRejected>()("StoreRejected", {
  reason: Refusal,
  message: Schema.String,
}) {}

export class StoreNotFound extends Schema.TaggedError<StoreNotFound>()("StoreNotFound", {
  id: Schema.Int,
  message: Schema.String,
}) {}

/** The stores, which only managers change (FR-14). */
export class KitchenManagerStores extends Manager.Contract<
  KitchenManagerStores,
  {
    list(): Effect.Effect<ReadonlyArray<Store>>;
    add(actorId: number, name: string): Effect.Effect<Store, StoreRejected>;
    rename(
      actorId: number,
      storeId: number,
      name: string,
    ): Effect.Effect<Store, StoreNotFound | StoreRejected>;
    /** Takes the store's tag off items; the items stay. */
    remove(actorId: number, storeId: number): Effect.Effect<void, StoreNotFound | StoreRejected>;
  }
>()("@h4hkit/skippy-kitchen-manager-contract/kitchen-manager/stores") {}

// Recipes --------------------------------------------------------------------------------------

export const Thumb = Schema.Literals(["up", "down"]);
export type Thumb = typeof Thumb.Type;

/** A unit an ingredient is measured in, such as cup or tbsp (FR-26). */
export class Unit extends Schema.Class<Unit>("Unit")({
  id: Schema.Int,
  name: Schema.String,
}) {}

/** An ingredient as it is to be: a quantity above 0, and a unit from the household's units. */
export class IngredientDraft extends Schema.Class<IngredientDraft>("IngredientDraft")({
  name: Name,
  quantity: Schema.optional(Schema.Number),
  unitId: Schema.optional(Schema.Int),
}) {}

export class Ingredient extends Schema.Class<Ingredient>("Ingredient")({
  name: Schema.String,
  quantity: Schema.optional(Schema.Number),
  unit: Schema.optional(Unit),
}) {}

/** A photo of the recipe, such as a cookbook page: one it has, or a new upload. */
export class RecipePhotoDraft extends Schema.Class<RecipePhotoDraft>("RecipePhotoDraft")({
  photoId: Schema.optional(Schema.Int),
  upload: Schema.optional(PhotoUpload),
}) {}

/** A part of a recipe, such as "For the sauce", with its ingredients and steps; unnamed when the
 * recipe isn't grouped into parts. */
export class RecipeSectionDraft extends Schema.Class<RecipeSectionDraft>("RecipeSectionDraft")({
  name: Schema.optional(Name),
  ingredients: Schema.Array(IngredientDraft),
  steps: Schema.Array(Text),
}) {}

export class RecipeSection extends Schema.Class<RecipeSection>("RecipeSection")({
  name: Schema.optional(Schema.String),
  ingredients: Schema.Array(Ingredient),
  steps: Schema.Array(Schema.String),
}) {}

/** Only the name is required (FR-25). */
export class RecipeDraft extends Schema.Class<RecipeDraft>("RecipeDraft")({
  name: Name,
  url: Schema.optional(Text),
  citation: Schema.optional(Text),
  photos: Schema.Array(RecipePhotoDraft),
  sections: Schema.Array(RecipeSectionDraft),
}) {}

export class ReviewDraft extends Schema.Class<ReviewDraft>("ReviewDraft")({
  thumb: Thumb,
  comment: Schema.optional(Text),
}) {}

export class Review extends Schema.Class<Review>("Review")({
  memberId: Schema.Int,
  thumb: Thumb,
  comment: Schema.optional(Schema.String),
  reviewedAt: Schema.DateTimeUtc,
}) {}

/** A planned meal that uses the recipe, today or later. */
export class RecipeUse extends Schema.Class<RecipeUse>("RecipeUse")({
  mealId: Schema.Int,
  day: LocalDate,
  meal: Schema.optional(Schema.String),
}) {}

export class RecipeSummary extends Schema.Class<RecipeSummary>("RecipeSummary")({
  id: Schema.Int,
  name: Schema.String,
  up: Schema.Int,
  down: Schema.Int,
  /** Has ingredients or steps, not only a name and where to find it. */
  filledIn: Schema.Boolean,
  addedBy: Schema.optional(Schema.Int),
}) {}

export class Recipe extends Schema.Class<Recipe>("Recipe")({
  id: Schema.Int,
  name: Schema.String,
  url: Schema.optional(Schema.String),
  citation: Schema.optional(Schema.String),
  photoIds: Schema.Array(Schema.Int),
  sections: Schema.Array(RecipeSection),
  up: Schema.Int,
  down: Schema.Int,
  reviews: Schema.Array(Review),
  upcoming: Schema.Array(RecipeUse),
  addedAt: Schema.DateTimeUtc,
  addedBy: Schema.optional(Schema.Int),
}) {}

export class RecipeNotFound extends Schema.TaggedError<RecipeNotFound>()("RecipeNotFound", {
  id: Schema.Int,
  message: Schema.String,
}) {}

export class RecipeRejected extends Schema.TaggedError<RecipeRejected>()("RecipeRejected", {
  reason: Refusal,
  message: Schema.String,
}) {}

/** The recipe collection and its reviews (FR-25–31), and the units ingredients are measured in. */
export class KitchenManagerRecipes extends Manager.Contract<
  KitchenManagerRecipes,
  {
    /** By name; every recipe for an empty one. */
    find(name: string): Effect.Effect<ReadonlyArray<RecipeSummary>>;
    /** With its reviews and the upcoming meals that use it, for the warning before removing. */
    get(recipeId: number, today: LocalDate): Effect.Effect<Recipe, RecipeNotFound>;
    add(actorId: number, draft: RecipeDraft): Effect.Effect<Recipe, RecipeRejected>;
    /** A member's own recipes; any, for a manager (FR-27). */
    update(
      actorId: number,
      recipeId: number,
      draft: RecipeDraft,
    ): Effect.Effect<Recipe, RecipeNotFound | RecipeRejected>;
    remove(actorId: number, recipeId: number): Effect.Effect<void, RecipeNotFound | RecipeRejected>;
    /** One per member, replaced when changed (FR-28). */
    review(
      actorId: number,
      recipeId: number,
      review: ReviewDraft,
    ): Effect.Effect<Recipe, RecipeNotFound>;
    removeReview(actorId: number, recipeId: number): Effect.Effect<Recipe, RecipeNotFound>;
    /** By name. */
    units(): Effect.Effect<ReadonlyArray<Unit>>;
    /** Managers only (FR-42). */
    addUnit(actorId: number, name: string): Effect.Effect<Unit, RecipeRejected>;
  }
>()("@h4hkit/skippy-kitchen-manager-contract/kitchen-manager/recipes") {}

// The meal plan --------------------------------------------------------------------------------

/** A dish of a meal: a recipe, or plain words such as "Leftovers". */
export class DishDraft extends Schema.Class<DishDraft>("DishDraft")({
  recipeId: Schema.optional(Schema.Int),
  words: Schema.optional(Name),
}) {}

export class Dish extends Schema.Class<Dish>("Dish")({
  name: Schema.String,
  /** None for plain words, or when its recipe was removed. */
  recipeId: Schema.optional(Schema.Int),
}) {}

export class MealDraft extends Schema.Class<MealDraft>("MealDraft")({
  day: LocalDate,
  /** None for the day's dinner; a name such as "Birthday brunch" otherwise. */
  name: Schema.optional(Name),
  dishes: Schema.Array(DishDraft),
}) {}

export class PlannedMeal extends Schema.Class<PlannedMeal>("PlannedMeal")({
  id: Schema.Int,
  day: LocalDate,
  name: Schema.optional(Schema.String),
  dishes: Schema.Array(Dish),
}) {}

export class SuggestionDraft extends Schema.Class<SuggestionDraft>("SuggestionDraft")({
  dish: DishDraft,
  day: Schema.optional(LocalDate),
  note: Schema.optional(Text),
}) {}

export class MealSuggestion extends Schema.Class<MealSuggestion>("MealSuggestion")({
  id: Schema.Int,
  dish: Dish,
  day: Schema.optional(LocalDate),
  note: Schema.optional(Schema.String),
  suggestedAt: Schema.DateTimeUtc,
  suggestedBy: Schema.optional(Schema.Int),
}) {}

export class MealNotFound extends Schema.TaggedError<MealNotFound>()("MealNotFound", {
  id: Schema.Int,
  message: Schema.String,
}) {}

export class MealRejected extends Schema.TaggedError<MealRejected>()("MealRejected", {
  reason: Refusal,
  message: Schema.String,
}) {}

export class SuggestionNotFound extends Schema.TaggedError<SuggestionNotFound>()(
  "SuggestionNotFound",
  { id: Schema.Int, message: Schema.String },
) {}

export class SuggestionRejected extends Schema.TaggedError<SuggestionRejected>()(
  "SuggestionRejected",
  { reason: Refusal, message: Schema.String },
) {}

/** The weekly meal plan and members' meal suggestions. Only managers change the plan (FR-32). */
export class KitchenManagerPlan extends Manager.Contract<
  KitchenManagerPlan,
  {
    /** Meals from `from` to `to`, both included: a week, or the calendar's range. */
    meals(from: LocalDate, to: LocalDate): Effect.Effect<ReadonlyArray<PlannedMeal>>;
    add(actorId: number, draft: MealDraft): Effect.Effect<PlannedMeal, MealRejected>;
    /** Changes or moves a meal (FR-35). */
    update(
      actorId: number,
      mealId: number,
      draft: MealDraft,
    ): Effect.Effect<PlannedMeal, MealNotFound | MealRejected>;
    remove(actorId: number, mealId: number): Effect.Effect<void, MealNotFound | MealRejected>;
    /** Every waiting suggestion, with who made it (FR-38). */
    suggestions(): Effect.Effect<ReadonlyArray<MealSuggestion>>;
    suggest(
      actorId: number,
      draft: SuggestionDraft,
    ): Effect.Effect<MealSuggestion, SuggestionRejected>;
    /** A member withdraws their own suggestion (FR-37). */
    withdraw(
      actorId: number,
      suggestionId: number,
    ): Effect.Effect<void, SuggestionNotFound | SuggestionRejected>;
    /** Puts a suggestion on the plan and stops it waiting, in one step. */
    accept(
      actorId: number,
      suggestionId: number,
      draft: MealDraft,
    ): Effect.Effect<PlannedMeal, SuggestionNotFound | MealRejected>;
    dismiss(
      actorId: number,
      suggestionId: number,
    ): Effect.Effect<void, SuggestionNotFound | SuggestionRejected>;
  }
>()("@h4hkit/skippy-kitchen-manager-contract/kitchen-manager/plan") {}
