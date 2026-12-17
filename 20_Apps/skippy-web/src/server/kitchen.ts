import {
  GroceryItem,
  GroceryList,
  ItemChange,
  ItemDraft,
  KitchenManagerList,
  KitchenManagerPlan,
  KitchenManagerRecipes,
  KitchenManagerStores,
  LocalDate,
  MealDraft,
  MealSuggestion,
  PlannedMeal,
  Recipe,
  RecipeDraft,
  RecipeSummary,
  ReviewDraft,
  Store,
  SuggestionDraft,
  Suggestions,
  Unit,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { createServerFn } from "@tanstack/react-start";
import { Effect, Option, Schema } from "effect";
import { encode } from "@/lib/wire";
import { answer, input, json, memberIdOf } from "./functions";
import { run } from "./runtime";

/**
 * The kitchen's server functions: the grocery list, the stores, recipes and the meal plan. Each
 * is a client of one kitchen manager service; every one needs a signed-in member, and the
 * managers check who may change what.
 */

const Id = Schema.Struct({ id: Schema.Int });
const Ids = Schema.Struct({ ids: Schema.Array(Schema.Int) });

// The grocery list -------------------------------------------------------------------------------

export const getList = createServerFn({ method: "GET" }).handler(() =>
  run(
    KitchenManagerList.use((m) => m.list()).pipe(Effect.map((list) => encode(GroceryList, list))),
  ),
);

export const AddItemInput = Schema.Struct({
  draft: ItemDraft,
  duplicate: Schema.Literals(["refuse", "allow"]),
});

export const addItem = createServerFn({ method: "POST" })
  .validator(json(AddItemInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (id) =>
        KitchenManagerList.use((m) => m.add(id, data.draft, data.duplicate)).pipe(
          Effect.map((item) => ({ ok: true as const, value: encode(GroceryItem, item) })),
          // The existing item comes back, so the page can offer to leave it, add another or change it.
          Effect.catchTag("DuplicateItem", (error) =>
            Effect.succeed({
              ok: false as const,
              tag: error._tag,
              message: error.message,
              existing: encode(GroceryItem, error.existing),
            }),
          ),
          Effect.catchTag("ItemRejected", (error) =>
            Effect.succeed({
              ok: false as const,
              tag: error._tag,
              reason: error.reason,
              message: error.message,
            }),
          ),
        ),
      ),
    ),
  );

export const UpdateItemInput = Schema.Struct({ id: Schema.Int, draft: ItemDraft });

export const updateItem = createServerFn({ method: "POST" })
  .validator(json(UpdateItemInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          GroceryItem,
          KitchenManagerList.use((m) => m.update(actor, data.id, data.draft)),
        ),
      ),
    ),
  );

export const removeItem = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Schema.Void,
          KitchenManagerList.use((m) => m.remove(actor, data.id)),
        ),
      ),
    ),
  );

export const getSuggestions = createServerFn({ method: "GET" })
  .validator(input(Schema.Struct({ today: LocalDate })))
  .handler(({ data }) =>
    run(
      KitchenManagerList.use((m) => m.suggest(data.today)).pipe(
        Effect.map((suggestions) => encode(Suggestions, suggestions)),
      ),
    ),
  );

// Each server function is written out: the compiler only turns a top-level createServerFn into
// a call to the server, so one made by a helper would run its handler in the browser.

/** A staple back on the list, as it was last bought (FR-9). */
export const addStaple = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          GroceryItem,
          KitchenManagerList.use((m) => m.addStaple(actor, data.id)),
        ),
      ),
    ),
  );

/** In the cart (FR-17). */
export const checkOffItem = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          GroceryItem,
          KitchenManagerList.use((m) => m.checkOff(actor, data.id)),
        ),
      ),
    ),
  );

/** Back to get: checked off by mistake (FR-17). */
export const uncheckItem = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          GroceryItem,
          KitchenManagerList.use((m) => m.uncheck(actor, data.id)),
        ),
      ),
    ),
  );

/** Takes the couldn't-find mark off (FR-18). */
export const clearNotFound = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          GroceryItem,
          KitchenManagerList.use((m) => m.clearNotFound(actor, data.id)),
        ),
      ),
    ),
  );

export const markNotFound = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ id: Schema.Int, storeId: Schema.optional(Schema.Int) })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          GroceryItem,
          KitchenManagerList.use((m) =>
            m.markNotFound(actor, data.id, Option.fromUndefinedOr(data.storeId)),
          ),
        ),
      ),
    ),
  );

export const markWrong = createServerFn({ method: "POST" })
  .validator(
    input(Schema.Struct({ id: Schema.Int, reason: Schema.String.check(Schema.isMaxLength(500)) })),
  )
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          GroceryItem,
          KitchenManagerList.use((m) => m.markWrong(actor, data.id, data.reason)),
        ),
      ),
    ),
  );

export const confirmItems = createServerFn({ method: "POST" })
  .validator(input(Ids))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Schema.Void,
          KitchenManagerList.use((m) => m.confirm(actor, data.ids)),
        ),
      ),
    ),
  );

export const HistoryView = Schema.Array(ItemChange);

export const getItemHistory = createServerFn({ method: "GET" })
  .validator(input(Id))
  .handler(({ data }) =>
    run(
      answer(
        HistoryView,
        KitchenManagerList.use((m) => m.history(data.id)),
      ),
    ),
  );

// Stores -----------------------------------------------------------------------------------------

export const addStore = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ name: Schema.String.check(Schema.isMaxLength(200)) })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Store,
          KitchenManagerStores.use((m) => m.add(actor, data.name)),
        ),
      ),
    ),
  );

export const renameStore = createServerFn({ method: "POST" })
  .validator(
    input(Schema.Struct({ id: Schema.Int, name: Schema.String.check(Schema.isMaxLength(200)) })),
  )
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Store,
          KitchenManagerStores.use((m) => m.rename(actor, data.id, data.name)),
        ),
      ),
    ),
  );

export const removeStore = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Schema.Void,
          KitchenManagerStores.use((m) => m.remove(actor, data.id)),
        ),
      ),
    ),
  );

// Recipes ----------------------------------------------------------------------------------------

export const RecipesView = Schema.Array(RecipeSummary);
export const UnitsView = Schema.Array(Unit);

/** The units an ingredient can be measured in (FR-26). */
export const getUnits = createServerFn({ method: "GET" }).handler(() =>
  run(
    KitchenManagerRecipes.use((m) => m.units()).pipe(
      Effect.map((units) => encode(UnitsView, units)),
    ),
  ),
);

/** Managers add a unit (FR-42). */
export const addUnit = createServerFn({ method: "POST" })
  .validator(input(Schema.Struct({ name: Schema.String.check(Schema.isMaxLength(200)) })))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Unit,
          KitchenManagerRecipes.use((m) => m.addUnit(actor, data.name)),
        ),
      ),
    ),
  );

export const findRecipes = createServerFn({ method: "GET" })
  .validator(input(Schema.Struct({ name: Schema.String.check(Schema.isMaxLength(200)) })))
  .handler(({ data }) =>
    run(
      KitchenManagerRecipes.use((m) => m.find(data.name)).pipe(
        Effect.map((found) => encode(RecipesView, found)),
      ),
    ),
  );

export const getRecipe = createServerFn({ method: "GET" })
  .validator(input(Schema.Struct({ id: Schema.Int, today: LocalDate })))
  .handler(({ data }) =>
    run(
      answer(
        Recipe,
        KitchenManagerRecipes.use((m) => m.get(data.id, data.today)),
      ),
    ),
  );

export const AddRecipeInput = Schema.Struct({ draft: RecipeDraft });
export const UpdateRecipeInput = Schema.Struct({ id: Schema.Int, draft: RecipeDraft });
export const ReviewInput = Schema.Struct({ id: Schema.Int, review: ReviewDraft });

export const addRecipe = createServerFn({ method: "POST" })
  .validator(json(AddRecipeInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Recipe,
          KitchenManagerRecipes.use((m) => m.add(actor, data.draft)),
        ),
      ),
    ),
  );

export const updateRecipe = createServerFn({ method: "POST" })
  .validator(json(UpdateRecipeInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Recipe,
          KitchenManagerRecipes.use((m) => m.update(actor, data.id, data.draft)),
        ),
      ),
    ),
  );

export const removeRecipe = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Schema.Void,
          KitchenManagerRecipes.use((m) => m.remove(actor, data.id)),
        ),
      ),
    ),
  );

export const reviewRecipe = createServerFn({ method: "POST" })
  .validator(json(ReviewInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Recipe,
          KitchenManagerRecipes.use((m) => m.review(actor, data.id, data.review)),
        ),
      ),
    ),
  );

export const removeReview = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Recipe,
          KitchenManagerRecipes.use((m) => m.removeReview(actor, data.id)),
        ),
      ),
    ),
  );

// The meal plan ----------------------------------------------------------------------------------

export const MealsView = Schema.Array(PlannedMeal);
export const SuggestionsView = Schema.Array(MealSuggestion);

/** A week of the plan, or the calendar's range. */
export const getMeals = createServerFn({ method: "GET" })
  .validator(input(Schema.Struct({ from: LocalDate, to: LocalDate })))
  .handler(({ data }) =>
    run(
      KitchenManagerPlan.use((m) => m.meals(data.from, data.to)).pipe(
        Effect.map((meals) => encode(MealsView, meals)),
      ),
    ),
  );

export const getMealSuggestions = createServerFn({ method: "GET" }).handler(() =>
  run(
    KitchenManagerPlan.use((m) => m.suggestions()).pipe(
      Effect.map((waiting) => encode(SuggestionsView, waiting)),
    ),
  ),
);

export const AddMealInput = Schema.Struct({ draft: MealDraft });
export const UpdateMealInput = Schema.Struct({ id: Schema.Int, draft: MealDraft });
export const SuggestMealInput = Schema.Struct({ draft: SuggestionDraft });

export const addMeal = createServerFn({ method: "POST" })
  .validator(json(AddMealInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          PlannedMeal,
          KitchenManagerPlan.use((m) => m.add(actor, data.draft)),
        ),
      ),
    ),
  );

export const updateMeal = createServerFn({ method: "POST" })
  .validator(json(UpdateMealInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          PlannedMeal,
          KitchenManagerPlan.use((m) => m.update(actor, data.id, data.draft)),
        ),
      ),
    ),
  );

export const removeMeal = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Schema.Void,
          KitchenManagerPlan.use((m) => m.remove(actor, data.id)),
        ),
      ),
    ),
  );

export const suggestMeal = createServerFn({ method: "POST" })
  .validator(json(SuggestMealInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          MealSuggestion,
          KitchenManagerPlan.use((m) => m.suggest(actor, data.draft)),
        ),
      ),
    ),
  );

export const withdrawSuggestion = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Schema.Void,
          KitchenManagerPlan.use((m) => m.withdraw(actor, data.id)),
        ),
      ),
    ),
  );

export const dismissSuggestion = createServerFn({ method: "POST" })
  .validator(input(Id))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          Schema.Void,
          KitchenManagerPlan.use((m) => m.dismiss(actor, data.id)),
        ),
      ),
    ),
  );

export const AcceptSuggestionInput = Schema.Struct({ id: Schema.Int, draft: MealDraft });

export const acceptSuggestion = createServerFn({ method: "POST" })
  .validator(json(AcceptSuggestionInput))
  .handler(({ data, context }) =>
    run(
      Effect.flatMap(memberIdOf(context), (actor) =>
        answer(
          PlannedMeal,
          KitchenManagerPlan.use((m) => m.accept(actor, data.id, data.draft)),
        ),
      ),
    ),
  );
