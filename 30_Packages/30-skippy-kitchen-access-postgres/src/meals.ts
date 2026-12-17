import {
  type DishDraftRecord,
  DishRecord,
  IngredientRecord,
  KitchenAccessError,
  KitchenAccessMeals,
  type LocalDate,
  type MealDraftRecord,
  MealRecord,
  type SuggestionDraftRecord,
  SuggestionRecord,
  UpcomingDishRecord,
  UpcomingMealRecord,
} from "@h4hkit/skippy-kitchen-access-contract";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { and, asc, eq, gte, inArray, lte, type SQL } from "drizzle-orm";
import { type Context, Effect, Option } from "effect";
import {
  dishes,
  mealDishes,
  meals,
  mealSuggestions,
  products,
  recipeIngredients,
  recipes,
} from "./schema";
import {
  type Database,
  failing,
  fromDate,
  KitchenStore,
  now,
  optional,
  type Query,
  tidy,
  type Transaction,
} from "./shared";

/** The meal plan and members' waiting suggestions. */
class KitchenMeals
  extends ResourceAccess.Base(KitchenAccessMeals)
  implements Context.Service.Shape<typeof KitchenAccessMeals>
{
  constructor(private readonly store: KitchenStore) {
    super();
  }

  private get db() {
    return this.store.db;
  }

  list(from: LocalDate, to: LocalDate) {
    return this.read(this.db, and(gte(meals.day, from), lte(meals.day, to))).pipe(
      failing("The meal plan could not be read."),
      Effect.withSpan("KitchenAccessMeals.list"),
    );
  }

  upcoming(today: LocalDate) {
    return Effect.gen({ self: this }, function* () {
      const planned = yield* this.read(this.db, gte(meals.day, today));
      const recipeIds = planned.flatMap((meal) =>
        meal.dishes.flatMap((dish) => (dish.recipeId === undefined ? [] : [dish.recipeId])),
      );
      const ingredients =
        recipeIds.length === 0
          ? []
          : yield* this.db
              .select({
                recipeId: recipeIngredients.recipeId,
                productId: products.id,
                name: products.name,
                quantity: recipeIngredients.quantity,
              })
              .from(recipeIngredients)
              .innerJoin(products, eq(products.id, recipeIngredients.productId))
              .where(inArray(recipeIngredients.recipeId, [...new Set(recipeIds)]))
              .orderBy(asc(recipeIngredients.recipeId), asc(recipeIngredients.position));
      return planned.map(
        (meal) =>
          new UpcomingMealRecord({
            mealId: meal.id,
            day: meal.day,
            ...optional("name", meal.name),
            dishes: meal.dishes.map(
              (dish) =>
                new UpcomingDishRecord({
                  name: dish.name,
                  ingredients: ingredients
                    .filter((each) => each.recipeId === dish.recipeId)
                    .map(
                      (each) =>
                        new IngredientRecord({
                          productId: each.productId,
                          name: each.name,
                          ...optional("quantity", each.quantity),
                        }),
                    ),
                }),
            ),
          }),
      );
    }).pipe(
      failing("The upcoming meals could not be read."),
      Effect.withSpan("KitchenAccessMeals.upcoming"),
    );
  }

  add(actorId: number, draft: MealDraftRecord) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      return yield* this.db.transaction((tx) => this.insertMeal(tx, actorId, draft, at));
    }).pipe(failing("The meal could not be added."), Effect.withSpan("KitchenAccessMeals.add"));
  }

  update(actorId: number, mealId: number, draft: MealDraftRecord) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const updated = yield* tx
            .update(meals)
            .set({
              day: draft.day,
              name: tidy(draft.name) ?? null,
              updatedAt: at,
              updatedBy: actorId,
            })
            .where(eq(meals.id, mealId))
            .returning();
          if (updated.length === 0) return Option.none();
          yield* tx.delete(mealDishes).where(eq(mealDishes.mealId, mealId));
          yield* this.writeDishes(tx, mealId, draft.dishes, actorId, at);
          const [meal] = yield* this.read(tx, eq(meals.id, mealId));
          return Option.fromNullishOr(meal);
        }),
      );
    }).pipe(
      failing("The meal could not be changed."),
      Effect.withSpan("KitchenAccessMeals.update"),
    );
  }

  remove(_actorId: number, mealId: number) {
    return this.db
      .transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.delete(mealDishes).where(eq(mealDishes.mealId, mealId));
          const removed = yield* tx.delete(meals).where(eq(meals.id, mealId)).returning();
          return removed.length > 0;
        }),
      )
      .pipe(
        failing("The meal could not be removed."),
        Effect.withSpan("KitchenAccessMeals.remove"),
      );
  }

  suggestions() {
    return this.readSuggestions(this.db).pipe(
      failing("The suggestions could not be read."),
      Effect.withSpan("KitchenAccessMeals.suggestions"),
    );
  }

  suggest(actorId: number, draft: SuggestionDraftRecord) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const dishId = yield* this.dishFor(tx, draft.dish, actorId, at);
          const [row] = yield* tx
            .insert(mealSuggestions)
            .values({
              dishId,
              day: draft.day ?? null,
              note: tidy(draft.note) ?? null,
              createdAt: at,
              createdBy: actorId,
              updatedAt: at,
              updatedBy: actorId,
            })
            .returning();
          const [suggestion] = row
            ? yield* this.readSuggestions(tx, eq(mealSuggestions.id, row.id))
            : [];
          if (!suggestion)
            return yield* new KitchenAccessError({ message: "The suggestion was not stored." });
          return suggestion;
        }),
      );
    }).pipe(
      failing("The suggestion could not be made."),
      Effect.withSpan("KitchenAccessMeals.suggest"),
    );
  }

  accept(actorId: number, suggestionId: number, draft: MealDraftRecord) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      return yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const closed = yield* tx
            .delete(mealSuggestions)
            .where(eq(mealSuggestions.id, suggestionId))
            .returning();
          if (closed.length === 0) return Option.none();
          return Option.some(yield* this.insertMeal(tx, actorId, draft, at));
        }),
      );
    }).pipe(
      failing("The suggestion could not be accepted."),
      Effect.withSpan("KitchenAccessMeals.accept"),
    );
  }

  closeSuggestion(suggestionId: number) {
    return this.db
      .delete(mealSuggestions)
      .where(eq(mealSuggestions.id, suggestionId))
      .returning()
      .pipe(
        Effect.map((rows) => rows.length > 0),
        failing("The suggestion could not be closed."),
        Effect.withSpan("KitchenAccessMeals.closeSuggestion"),
      );
  }

  private insertMeal(tx: Transaction, actorId: number, draft: MealDraftRecord, at: Date) {
    return Effect.gen({ self: this }, function* () {
      const [row] = yield* tx
        .insert(meals)
        .values({
          day: draft.day,
          name: tidy(draft.name) ?? null,
          createdAt: at,
          createdBy: actorId,
          updatedAt: at,
          updatedBy: actorId,
        })
        .returning();
      if (!row) return yield* new KitchenAccessError({ message: "The meal was not stored." });
      yield* this.writeDishes(tx, row.id, draft.dishes, actorId, at);
      const [meal] = yield* this.read(tx, eq(meals.id, row.id));
      if (!meal) return yield* new KitchenAccessError({ message: "The meal was not stored." });
      return meal;
    });
  }

  private writeDishes(
    tx: Transaction,
    mealId: number,
    drafts: ReadonlyArray<DishDraftRecord>,
    actorId: number,
    at: Date,
  ) {
    return Effect.gen({ self: this }, function* () {
      const rows: Array<typeof mealDishes.$inferInsert> = [];
      for (const draft of drafts) {
        const dishId = yield* this.dishFor(tx, draft, actorId, at);
        if (!rows.some((row) => row.dishId === dishId)) {
          rows.push({ mealId, position: rows.length, dishId });
        }
      }
      if (rows.length > 0) yield* tx.insert(mealDishes).values(rows);
    });
  }

  /** The dish of a recipe, or of plain words. */
  private dishFor(tx: Transaction, draft: DishDraftRecord, actorId: number, at: Date) {
    return Effect.gen({ self: this }, function* () {
      if (draft.recipeId !== undefined) {
        const [recipe] = yield* tx.select().from(recipes).where(eq(recipes.id, draft.recipeId));
        if (recipe) return recipe.dishId;
      }
      const words = tidy(draft.words);
      if (!words)
        return yield* new KitchenAccessError({ message: "A dish needs a recipe or words." });
      return (yield* this.store.dish(tx, words, actorId, at)).id;
    });
  }

  private read(q: Query, where: SQL | undefined) {
    return Effect.gen(function* () {
      const db = q as Database;
      const rows = yield* db
        .select()
        .from(meals)
        .where(where)
        .orderBy(asc(meals.day), asc(meals.id));
      if (rows.length === 0) return [] as Array<MealRecord>;
      const parts = yield* db
        .select({
          mealId: mealDishes.mealId,
          dishId: dishes.id,
          name: dishes.name,
          recipeId: recipes.id,
        })
        .from(mealDishes)
        .innerJoin(dishes, eq(dishes.id, mealDishes.dishId))
        .leftJoin(recipes, eq(recipes.dishId, dishes.id))
        .where(
          inArray(
            mealDishes.mealId,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(asc(mealDishes.mealId), asc(mealDishes.position));
      return rows.map(
        (row) =>
          new MealRecord({
            id: row.id,
            day: row.day,
            ...optional("name", row.name),
            dishes: parts
              .filter((part) => part.mealId === row.id)
              .map(
                (part) =>
                  new DishRecord({
                    dishId: part.dishId,
                    name: part.name,
                    ...optional("recipeId", part.recipeId),
                  }),
              ),
          }),
      );
    });
  }

  private readSuggestions(q: Query, where?: SQL) {
    return Effect.gen(function* () {
      const rows = yield* (q as Database)
        .select({
          suggestion: mealSuggestions,
          name: dishes.name,
          recipeId: recipes.id,
        })
        .from(mealSuggestions)
        .innerJoin(dishes, eq(dishes.id, mealSuggestions.dishId))
        .leftJoin(recipes, eq(recipes.dishId, dishes.id))
        .where(where)
        .orderBy(asc(mealSuggestions.createdAt), asc(mealSuggestions.id));
      return rows.map(
        ({ suggestion, name, recipeId }) =>
          new SuggestionRecord({
            id: suggestion.id,
            dish: new DishRecord({
              dishId: suggestion.dishId,
              name,
              ...optional("recipeId", recipeId),
            }),
            ...optional("day", suggestion.day),
            ...optional("note", suggestion.note),
            createdAt: fromDate(suggestion.createdAt),
            ...optional("createdBy", suggestion.createdBy),
          }),
      );
    });
  }
}

/** The meal plan in Postgres. */
export const KitchenAccessMealsPostgres = ResourceAccess.layer(
  KitchenAccessMeals,
  Effect.gen(function* () {
    const { drizzle } = yield* DatabaseUtility;
    return new KitchenMeals(new KitchenStore(drizzle));
  }),
);
