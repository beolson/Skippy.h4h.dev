import {
  DuplicateName,
  KitchenAccessError,
  KitchenAccessRecipes,
  type LocalDate,
  MealUseRecord,
  MemberReviewRecord,
  type RecipeDraftRecord,
  RecipeRecord,
  RecipeSummaryRecord,
  type ReviewRecord,
  SectionRecord,
  type Thumb,
  UnitRecord,
} from "@h4hkit/skippy-kitchen-access-contract";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { StorageUtility } from "@h4hkit/skippy-storage-utility-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { and, asc, eq, gte, ilike, inArray } from "drizzle-orm";
import { type Context, Effect, Option } from "effect";
import {
  dishes,
  mealDishes,
  meals,
  products,
  recipeIngredients,
  recipePhotos,
  recipeReviews,
  recipeSections,
  recipeSteps,
  recipes,
  units,
} from "./schema";
import {
  type Database,
  failing,
  fromDate,
  isConflict,
  KitchenStore,
  type Storage,
  nameKey,
  now,
  optional,
  type Query,
  tidy,
  toIngredient,
  type Transaction,
} from "./shared";

/** The `thumbs` lookup, as seeded. */
const thumbIds = { up: 1, down: 2 } as const satisfies Record<Thumb, number>;
const thumbOf = (id: number): Thumb => (id === thumbIds.down ? "down" : "up");

/** Recipes, their ingredients, steps, photos and reviews. */
class KitchenRecipes
  extends ResourceAccess.Base(KitchenAccessRecipes)
  implements Context.Service.Shape<typeof KitchenAccessRecipes>
{
  constructor(
    private readonly store: KitchenStore,
    private readonly storage: Storage,
  ) {
    super();
  }

  private get db() {
    return this.store.db;
  }

  find(name: string) {
    return Effect.gen({ self: this }, function* () {
      const text = tidy(name);
      const rows = yield* this.db
        .select({ id: recipes.id, name: dishes.name, createdBy: recipes.createdBy })
        .from(recipes)
        .innerJoin(dishes, eq(dishes.id, recipes.dishId))
        .where(
          text ? ilike(dishes.name, `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`) : undefined,
        )
        .orderBy(asc(dishes.name));
      if (rows.length === 0) return [];
      const ids = rows.map((row) => row.id);
      const reviews = yield* this.db
        .select({ recipeId: recipeReviews.recipeId, thumbId: recipeReviews.thumbId })
        .from(recipeReviews)
        .where(inArray(recipeReviews.recipeId, ids));
      const ingredients = yield* this.db
        .selectDistinct({ recipeId: recipeIngredients.recipeId })
        .from(recipeIngredients)
        .where(inArray(recipeIngredients.recipeId, ids));
      const steps = yield* this.db
        .selectDistinct({ recipeId: recipeSteps.recipeId })
        .from(recipeSteps)
        .where(inArray(recipeSteps.recipeId, ids));
      const filled = new Set([...ingredients, ...steps].map((row) => row.recipeId));
      return rows.map(
        (row) =>
          new RecipeSummaryRecord({
            id: row.id,
            name: row.name,
            up: reviews.filter((r) => r.recipeId === row.id && r.thumbId === thumbIds.up).length,
            down: reviews.filter((r) => r.recipeId === row.id && r.thumbId === thumbIds.down)
              .length,
            filledIn: filled.has(row.id),
            ...optional("createdBy", row.createdBy),
          }),
      );
    }).pipe(
      failing("The recipes could not be read."),
      Effect.withSpan("KitchenAccessRecipes.find"),
    );
  }

  get(recipeId: number, today: LocalDate) {
    return this.read(this.db, recipeId, today).pipe(
      failing("The recipe could not be read."),
      Effect.withSpan("KitchenAccessRecipes.get"),
    );
  }

  add(actorId: number, draft: RecipeDraftRecord) {
    return Effect.gen({ self: this }, function* () {
      const photoIds = yield* this.photosOf(draft, actorId);
      const at = yield* now;
      const recipeId = yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const dish = yield* this.store.dish(tx, draft.name, actorId, at);
          const [taken] = yield* tx.select().from(recipes).where(eq(recipes.dishId, dish.id));
          if (taken) return yield* new DuplicateName({ name: dish.name });
          const [row] = yield* tx
            .insert(recipes)
            .values({
              dishId: dish.id,
              url: tidy(draft.url) ?? null,
              citation: tidy(draft.citation) ?? null,
              createdAt: at,
              createdBy: actorId,
              updatedAt: at,
              updatedBy: actorId,
            })
            .returning();
          if (!row) return yield* new KitchenAccessError({ message: "The recipe was not stored." });
          yield* this.writeParts(tx, row.id, draft, photoIds, actorId, at);
          return row.id;
        }),
      );
      const added = yield* this.read(this.db, recipeId, dayOf(at));
      return Option.getOrThrowWith(
        added,
        () => new KitchenAccessError({ message: "The recipe was not stored." }),
      );
    }).pipe(failing("The recipe could not be added."), Effect.withSpan("KitchenAccessRecipes.add"));
  }

  update(actorId: number, recipeId: number, draft: RecipeDraftRecord) {
    return Effect.gen({ self: this }, function* () {
      const photoIds = yield* this.photosOf(draft, actorId);
      const at = yield* now;
      const found = yield* this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const [current] = yield* tx
            .select({ recipe: recipes, dish: dishes })
            .from(recipes)
            .innerJoin(dishes, eq(dishes.id, recipes.dishId))
            .where(eq(recipes.id, recipeId));
          if (!current) return false;
          const name = tidy(draft.name) ?? current.dish.name;
          const key = nameKey(name);
          let dishId = current.dish.id;
          if (key === current.dish.nameKey) {
            if (name !== current.dish.name) {
              yield* tx
                .update(dishes)
                .set({ name, updatedAt: at, updatedBy: actorId })
                .where(eq(dishes.id, dishId));
            }
          } else {
            const [other] = yield* tx.select().from(dishes).where(eq(dishes.nameKey, key));
            if (other) {
              // A dish of that name already exists: the recipe moves to it, unless it has one.
              const [taken] = yield* tx.select().from(recipes).where(eq(recipes.dishId, other.id));
              if (taken) return yield* new DuplicateName({ name: other.name });
              dishId = other.id;
            } else {
              // Renamed: meals that use the dish show the new name.
              yield* tx
                .update(dishes)
                .set({ name, nameKey: key, updatedAt: at, updatedBy: actorId })
                .where(eq(dishes.id, dishId));
            }
          }
          yield* tx
            .update(recipes)
            .set({
              dishId,
              url: tidy(draft.url) ?? null,
              citation: tidy(draft.citation) ?? null,
              updatedAt: at,
              updatedBy: actorId,
            })
            .where(eq(recipes.id, recipeId));
          yield* this.clearParts(tx, recipeId);
          yield* this.writeParts(tx, recipeId, draft, photoIds, actorId, at);
          return true;
        }),
      );
      return found ? yield* this.read(this.db, recipeId, dayOf(at)) : Option.none();
    }).pipe(
      failing("The recipe could not be changed."),
      Effect.withSpan("KitchenAccessRecipes.update"),
    );
  }

  remove(_actorId: number, recipeId: number) {
    return this.db
      .transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          yield* tx.delete(recipeReviews).where(eq(recipeReviews.recipeId, recipeId));
          yield* this.clearParts(tx, recipeId);
          // Its dish stays, so meals and suggestions keep the name (FR-31).
          const removed = yield* tx.delete(recipes).where(eq(recipes.id, recipeId)).returning();
          return removed.length > 0;
        }),
      )
      .pipe(
        failing("The recipe could not be removed."),
        Effect.withSpan("KitchenAccessRecipes.remove"),
      );
  }

  review(actorId: number, recipeId: number, review: ReviewRecord) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      const [recipe] = yield* this.db.select().from(recipes).where(eq(recipes.id, recipeId));
      if (!recipe) return Option.none();
      const values = {
        thumbId: thumbIds[review.thumb],
        comment: tidy(review.comment) ?? null,
        reviewedAt: at,
      };
      yield* this.db
        .insert(recipeReviews)
        .values({ recipeId, memberId: actorId, ...values })
        .onConflictDoUpdate({
          target: [recipeReviews.recipeId, recipeReviews.memberId],
          set: values,
        });
      return yield* this.read(this.db, recipeId, dayOf(at));
    }).pipe(
      failing("The review could not be saved."),
      Effect.withSpan("KitchenAccessRecipes.review"),
    );
  }

  removeReview(actorId: number, recipeId: number) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      yield* this.db
        .delete(recipeReviews)
        .where(and(eq(recipeReviews.recipeId, recipeId), eq(recipeReviews.memberId, actorId)));
      return yield* this.read(this.db, recipeId, dayOf(at));
    }).pipe(
      failing("The review could not be removed."),
      Effect.withSpan("KitchenAccessRecipes.removeReview"),
    );
  }

  units() {
    return this.db
      .select()
      .from(units)
      .orderBy(asc(units.name))
      .pipe(
        Effect.map((rows) => rows.map((row) => new UnitRecord({ id: row.id, name: row.name }))),
        failing("The units could not be read."),
        Effect.withSpan("KitchenAccessRecipes.units"),
      );
  }

  addUnit(actorId: number, name: string) {
    return Effect.gen({ self: this }, function* () {
      const at = yield* now;
      const [row] = yield* this.db
        .insert(units)
        .values({ name, createdAt: at, createdBy: actorId, updatedAt: at, updatedBy: actorId })
        .returning();
      if (!row) return yield* new KitchenAccessError({ message: "The unit was not stored." });
      return new UnitRecord({ id: row.id, name: row.name });
    }).pipe(
      Effect.catchIf(isConflict, () => Effect.fail(new DuplicateName({ name }))),
      failing("The unit could not be added."),
      Effect.withSpan("KitchenAccessRecipes.addUnit"),
    );
  }

  /** Uploads the draft's new photos; every photo's id, in order. */
  private photosOf(draft: RecipeDraftRecord, actorId: number) {
    return Effect.forEach(draft.photos, (photo) =>
      photo.upload
        ? this.store.upload(this.storage, photo.upload, actorId)
        : Effect.succeed(photo.photoId),
    ).pipe(Effect.map((ids) => ids.filter((id): id is number => id !== undefined)));
  }

  private clearParts(tx: Transaction, recipeId: number) {
    return Effect.gen(function* () {
      // Steps and ingredients point to their section, so they go first.
      yield* tx.delete(recipeSteps).where(eq(recipeSteps.recipeId, recipeId));
      yield* tx.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, recipeId));
      yield* tx.delete(recipeSections).where(eq(recipeSections.recipeId, recipeId));
      yield* tx.delete(recipePhotos).where(eq(recipePhotos.recipeId, recipeId));
    });
  }

  /** The draft's photos and sections, with their ingredients and steps, written whole. */
  private writeParts(
    tx: Transaction,
    recipeId: number,
    draft: RecipeDraftRecord,
    photoIds: ReadonlyArray<number>,
    actorId: number,
    at: Date,
  ) {
    return Effect.gen({ self: this }, function* () {
      if (photoIds.length > 0) {
        yield* tx
          .insert(recipePhotos)
          .values(photoIds.map((photoId, position) => ({ recipeId, position, photoId })));
      }
      const sections = draft.sections
        .map((section) => ({
          name: tidy(section.name) ?? null,
          ingredients: section.ingredients.filter((each) => tidy(each.name)),
          steps: section.steps.map((step) => step.trim()).filter((step) => step !== ""),
        }))
        .filter(
          (section) =>
            section.steps.length > 0 || section.ingredients.length > 0 || section.name !== null,
        );
      for (const [position, section] of sections.entries()) {
        yield* tx.insert(recipeSections).values({ recipeId, position, name: section.name });
        const rows: Array<typeof recipeIngredients.$inferInsert> = [];
        for (const [index, ingredient] of section.ingredients.entries()) {
          const product = yield* this.store.product(tx, ingredient.name, actorId, at);
          rows.push({
            recipeId,
            section: position,
            position: index,
            productId: product.id,
            quantity: ingredient.quantity ?? null,
            unitId: ingredient.unitId ?? null,
          });
        }
        if (rows.length > 0) yield* tx.insert(recipeIngredients).values(rows);
        if (section.steps.length > 0) {
          yield* tx.insert(recipeSteps).values(
            section.steps.map((text, index) => ({
              recipeId,
              section: position,
              position: index,
              text,
            })),
          );
        }
      }
    });
  }

  private read(q: Query, recipeId: number, today: LocalDate) {
    return Effect.gen(function* () {
      const db = q as Database;
      const [found] = yield* db
        .select({ recipe: recipes, dish: dishes })
        .from(recipes)
        .innerJoin(dishes, eq(dishes.id, recipes.dishId))
        .where(eq(recipes.id, recipeId));
      if (!found) return Option.none();
      const { recipe, dish } = found;
      const photos = yield* db
        .select()
        .from(recipePhotos)
        .where(eq(recipePhotos.recipeId, recipeId))
        .orderBy(asc(recipePhotos.position));
      const ingredients = yield* db
        .select({
          section: recipeIngredients.section,
          productId: products.id,
          name: products.name,
          quantity: recipeIngredients.quantity,
          unitId: units.id,
          unit: units.name,
        })
        .from(recipeIngredients)
        .innerJoin(products, eq(products.id, recipeIngredients.productId))
        .leftJoin(units, eq(units.id, recipeIngredients.unitId))
        .where(eq(recipeIngredients.recipeId, recipeId))
        .orderBy(asc(recipeIngredients.section), asc(recipeIngredients.position));
      const sections = yield* db
        .select()
        .from(recipeSections)
        .where(eq(recipeSections.recipeId, recipeId))
        .orderBy(asc(recipeSections.position));
      const steps = yield* db
        .select()
        .from(recipeSteps)
        .where(eq(recipeSteps.recipeId, recipeId))
        .orderBy(asc(recipeSteps.section), asc(recipeSteps.position));
      const reviews = yield* db
        .select()
        .from(recipeReviews)
        .where(eq(recipeReviews.recipeId, recipeId))
        .orderBy(asc(recipeReviews.reviewedAt));
      const uses = yield* db
        .selectDistinct({ id: meals.id, day: meals.day, name: meals.name })
        .from(mealDishes)
        .innerJoin(meals, eq(meals.id, mealDishes.mealId))
        .where(and(eq(mealDishes.dishId, dish.id), gte(meals.day, today)))
        .orderBy(asc(meals.day), asc(meals.id));
      return Option.some(
        new RecipeRecord({
          id: recipe.id,
          dishId: dish.id,
          name: dish.name,
          ...optional("url", recipe.url),
          ...optional("citation", recipe.citation),
          photoIds: photos.map((photo) => photo.photoId),
          sections: sections.map(
            (section) =>
              new SectionRecord({
                ...optional("name", section.name),
                ingredients: ingredients
                  .filter((each) => each.section === section.position)
                  .map(toIngredient),
                steps: steps
                  .filter((step) => step.section === section.position)
                  .map((step) => step.text),
              }),
          ),
          reviews: reviews.map(
            (review) =>
              new MemberReviewRecord({
                memberId: review.memberId,
                thumb: thumbOf(review.thumbId),
                ...optional("comment", review.comment),
                reviewedAt: fromDate(review.reviewedAt),
              }),
          ),
          upcoming: uses.map(
            (use) =>
              new MealUseRecord({ mealId: use.id, day: use.day, ...optional("name", use.name) }),
          ),
          createdAt: fromDate(recipe.createdAt),
          ...optional("createdBy", recipe.createdBy),
          updatedAt: fromDate(recipe.updatedAt),
          ...optional("updatedBy", recipe.updatedBy),
        }),
      );
    });
  }
}

/** The UTC day of a time: only used to list upcoming uses after a change. */
const dayOf = (at: Date): LocalDate => at.toISOString().slice(0, 10);

/** Recipes in Postgres, with their photos in the bucket. */
export const KitchenAccessRecipesPostgres = ResourceAccess.layer(
  KitchenAccessRecipes,
  Effect.gen(function* () {
    const { drizzle } = yield* DatabaseUtility;
    const storage = yield* StorageUtility;
    return new KitchenRecipes(new KitchenStore(drizzle), storage);
  }),
);
