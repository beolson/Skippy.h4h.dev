import {
  IngredientDraftRecord,
  KitchenAccessRecipes,
  type RecipeRecord,
  RecipeDraftRecord,
  RecipePhotoDraftRecord,
  ReviewRecord,
  SectionRecord,
} from "@h4hkit/skippy-kitchen-access-contract";
import {
  Ingredient,
  KitchenManagerRecipes,
  type LocalDate,
  Recipe,
  type RecipeDraft,
  RecipeNotFound,
  RecipeRejected,
  RecipeSummary,
  RecipeUse,
  Review,
  type ReviewDraft,
  StepSection,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { Manager } from "@h4hkit/service-ifx";
import { DateTime, Effect, Option } from "effect";
import { actorOf, mayChange, photoProblem, tidy, toUpload } from "./shared";

const notFound = (id: number) =>
  new RecipeNotFound({ id, message: "That recipe no longer exists." });
const invalid = (message: string) => new RecipeRejected({ reason: "invalid", message });
const forbidden = () =>
  new RecipeRejected({
    reason: "forbidden",
    message: "Only the member who added it, or a manager, can change this recipe.",
  });
const duplicate = (name: string) =>
  new RecipeRejected({ reason: "duplicate", message: `There is already a recipe called ${name}.` });

const optional = <K extends string, A>(key: K, value: A | undefined) =>
  (value === undefined ? {} : { [key]: value }) as { [P in K]?: A };

/** A link must be a web address. */
const isLink = (url: string) => {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
};

/** The draft, tidied, or why it can't be kept. */
const checkDraft = (draft: RecipeDraft) =>
  Effect.gen(function* () {
    const name = tidy(draft.name);
    if (!name) return yield* invalid("A recipe needs a name.");
    const url = tidy(draft.url);
    if (url && !isLink(url))
      return yield* invalid("The link must be a web address, starting http.");
    for (const photo of draft.photos) {
      const problem = photoProblem(photo.upload);
      if (problem) return yield* invalid(problem);
    }
    return new RecipeDraftRecord({
      name,
      ...optional("url", url),
      ...optional("citation", tidy(draft.citation)),
      photos: draft.photos.flatMap((photo) => {
        const upload = toUpload(photo.upload);
        return upload
          ? [new RecipePhotoDraftRecord({ upload })]
          : photo.photoId === undefined
            ? []
            : [new RecipePhotoDraftRecord({ photoId: photo.photoId })];
      }),
      ingredients: draft.ingredients.flatMap((ingredient) => {
        const named = tidy(ingredient.name);
        return named
          ? [
              new IngredientDraftRecord({
                name: named,
                ...optional("quantity", tidy(ingredient.quantity)),
              }),
            ]
          : [];
      }),
      sections: draft.sections.map(
        (section) =>
          new SectionRecord({
            ...optional("name", tidy(section.name)),
            steps: section.steps.map((step) => step.trim()).filter((step) => step !== ""),
          }),
      ),
    });
  });

const toRecipe = (record: RecipeRecord) =>
  new Recipe({
    id: record.id,
    name: record.name,
    ...optional("url", record.url),
    ...optional("citation", record.citation),
    photoIds: record.photoIds,
    ingredients: record.ingredients.map(
      (each) => new Ingredient({ name: each.name, ...optional("quantity", each.quantity) }),
    ),
    sections: record.sections.map(
      (section) => new StepSection({ ...optional("name", section.name), steps: section.steps }),
    ),
    up: record.reviews.filter((review) => review.thumb === "up").length,
    down: record.reviews.filter((review) => review.thumb === "down").length,
    reviews: record.reviews.map(
      (review) =>
        new Review({
          memberId: review.memberId,
          thumb: review.thumb,
          ...optional("comment", review.comment),
          reviewedAt: review.reviewedAt,
        }),
    ),
    upcoming: record.upcoming.map(
      (use) => new RecipeUse({ mealId: use.mealId, day: use.day, ...optional("meal", use.name) }),
    ),
    addedAt: record.createdAt,
    ...optional("addedBy", record.createdBy),
  });

/** The UTC day, for the upcoming uses a change returns; `get` takes the household's own. */
const todayUtc = Effect.map(DateTime.now, (now) => DateTime.formatIsoDateUtc(now));

/** The recipe collection and its reviews. */
export const KitchenManagerRecipesLive = Manager.layer(
  KitchenManagerRecipes,
  Effect.gen(function* () {
    const recipes = yield* KitchenAccessRecipes;
    const members = yield* UserAccessMembers;

    const found = (recipeId: number) =>
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.fail(notFound(recipeId)),
          onSome: (record: RecipeRecord) => Effect.succeed(toRecipe(record)),
        }),
      );

    /** The recipe, if the actor may change it (FR-27). */
    const changeable = (actorId: number, recipeId: number) =>
      Effect.gen(function* () {
        const recipe = yield* recipes.get(recipeId, yield* todayUtc).pipe(Effect.orDie);
        if (Option.isNone(recipe)) return yield* notFound(recipeId);
        const actor = yield* actorOf(members, actorId);
        if (!mayChange(actor, recipe.value.createdBy)) return yield* forbidden();
      });

    return {
      find: Effect.fn("KitchenManagerRecipes.find")(function* (name: string) {
        const found = yield* recipes.find(name.trim()).pipe(Effect.orDie);
        return found.map(
          (each) =>
            new RecipeSummary({
              id: each.id,
              name: each.name,
              up: each.up,
              down: each.down,
              filledIn: each.filledIn,
              ...optional("addedBy", each.createdBy),
            }),
        );
      }),

      get: Effect.fn("KitchenManagerRecipes.get")(function* (recipeId: number, today: LocalDate) {
        return yield* recipes.get(recipeId, today).pipe(Effect.orDie, found(recipeId));
      }),

      add: Effect.fn("KitchenManagerRecipes.add")(function* (actorId: number, draft: RecipeDraft) {
        const record = yield* checkDraft(draft);
        const added = yield* recipes.add(actorId, record).pipe(
          Effect.catchTag("DuplicateName", (error) => Effect.fail(duplicate(error.name))),
          Effect.catchTag("KitchenAccessError", (error) => Effect.die(error)),
        );
        return toRecipe(added);
      }),

      update: Effect.fn("KitchenManagerRecipes.update")(function* (
        actorId: number,
        recipeId: number,
        draft: RecipeDraft,
      ) {
        const record = yield* checkDraft(draft);
        yield* changeable(actorId, recipeId);
        return yield* recipes.update(actorId, recipeId, record).pipe(
          Effect.catchTag("DuplicateName", (error) => Effect.fail(duplicate(error.name))),
          Effect.catchTag("KitchenAccessError", (error) => Effect.die(error)),
          found(recipeId),
        );
      }),

      remove: Effect.fn("KitchenManagerRecipes.remove")(function* (
        actorId: number,
        recipeId: number,
      ) {
        yield* changeable(actorId, recipeId);
        const removed = yield* recipes.remove(actorId, recipeId).pipe(Effect.orDie);
        if (!removed) return yield* notFound(recipeId);
      }),

      review: Effect.fn("KitchenManagerRecipes.review")(function* (
        actorId: number,
        recipeId: number,
        review: ReviewDraft,
      ) {
        const comment = review.comment?.trim();
        return yield* recipes
          .review(
            actorId,
            recipeId,
            new ReviewRecord({ thumb: review.thumb, ...(comment ? { comment } : {}) }),
          )
          .pipe(Effect.orDie, found(recipeId));
      }),

      removeReview: Effect.fn("KitchenManagerRecipes.removeReview")(function* (
        actorId: number,
        recipeId: number,
      ) {
        return yield* recipes.removeReview(actorId, recipeId).pipe(Effect.orDie, found(recipeId));
      }),
    };
  }),
);
