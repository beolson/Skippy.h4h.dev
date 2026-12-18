import {
  DishDraftRecord,
  type DishRecord,
  KitchenAccessMeals,
  MealDraftRecord,
  type MealRecord,
  SuggestionDraftRecord,
  type SuggestionRecord,
} from "@h4hkit/skippy-kitchen-access-contract";
import {
  Dish,
  type DishDraft,
  KitchenManagerPlan,
  type LocalDate,
  type MealDraft,
  MealNotFound,
  MealRejected,
  MealSuggestion,
  PlannedMeal,
  type SuggestionDraft,
  SuggestionNotFound,
  SuggestionRejected,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { Manager } from "@h4hkit/service-ifx";
import { DateTime, Effect, Option } from "effect";
import { actorOf, isManager, tidy } from "./shared";

/** The most days one read covers: the calendar asks for a few weeks at most. */
const maxDays = 92;

const mealNotFound = (id: number) =>
  new MealNotFound({ id, message: "That meal is no longer planned." });
const suggestionNotFound = (id: number) =>
  new SuggestionNotFound({ id, message: "That suggestion is no longer waiting." });
const planForbidden = () =>
  new MealRejected({
    reason: "forbidden",
    message: "Only a household manager can change the meal plan.",
  });

const toDish = (dish: DishRecord) =>
  new Dish({
    name: dish.name,
    ...(dish.recipeId === undefined ? {} : { recipeId: dish.recipeId }),
  });

const toMeal = (meal: MealRecord) =>
  new PlannedMeal({
    id: meal.id,
    day: meal.day,
    ...(meal.name === undefined ? {} : { name: meal.name }),
    dishes: meal.dishes.map(toDish),
  });

const toSuggestion = (suggestion: SuggestionRecord) =>
  new MealSuggestion({
    id: suggestion.id,
    dish: toDish(suggestion.dish),
    ...(suggestion.day === undefined ? {} : { day: suggestion.day }),
    ...(suggestion.note === undefined ? {} : { note: suggestion.note }),
    suggestedAt: suggestion.createdAt,
    ...(suggestion.createdBy === undefined ? {} : { suggestedBy: suggestion.createdBy }),
  });

const isDay = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
};

/** The Monday that starts the week of a day. */
const mondayOf = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
};

const toDishRecord = (dish: DishDraft) => {
  const words = tidy(dish.words);
  return dish.recipeId !== undefined
    ? new DishDraftRecord({ recipeId: dish.recipeId, ...(words ? { words } : {}) })
    : words
      ? new DishDraftRecord({ words })
      : undefined;
};

/** The weekly plan and members' suggestions. */
export const KitchenManagerPlanLive = Manager.layer(
  KitchenManagerPlan,
  Effect.gen(function* () {
    const meals = yield* KitchenAccessMeals;
    const members = yield* UserAccessMembers;

    const asManager = (actorId: number) =>
      Effect.flatMap(actorOf(members, actorId), (actor) =>
        isManager(actor) ? Effect.void : Effect.fail(planForbidden()),
      );

    /**
     * The draft, tidied, or why it can't be planned. Any current or future week can be planned
     * (FR-32): a day before this week's Monday, a day either side for time zones, is refused.
     */
    const checkMeal = (draft: MealDraft) =>
      Effect.gen(function* () {
        const invalid = (message: string) => new MealRejected({ reason: "invalid", message });
        if (!isDay(draft.day)) return yield* invalid("That isn't a day.");
        const yesterday = DateTime.formatIsoDateUtc(
          DateTime.subtract(yield* DateTime.now, { days: 1 }),
        );
        if (draft.day < mondayOf(yesterday))
          return yield* invalid("Only this week and later can be planned.");
        const dishes = draft.dishes.flatMap((dish) => {
          const record = toDishRecord(dish);
          return record ? [record] : [];
        });
        if (dishes.length === 0)
          return yield* invalid("A meal needs a recipe or some words, such as Leftovers.");
        const name = tidy(draft.name);
        return new MealDraftRecord({ day: draft.day, ...(name ? { name } : {}), dishes });
      });

    return {
      meals: Effect.fn("KitchenManagerPlan.meals")(function* (from: LocalDate, to: LocalDate) {
        if (!isDay(from) || !isDay(to) || to < from) return [];
        const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
        if (span > maxDays) return [];
        const planned = yield* meals.list(from, to).pipe(Effect.orDie);
        return planned.map(toMeal);
      }),

      add: Effect.fn("KitchenManagerPlan.add")(function* (actorId: number, draft: MealDraft) {
        yield* asManager(actorId);
        const record = yield* checkMeal(draft);
        return toMeal(yield* meals.add(actorId, record).pipe(Effect.orDie));
      }),

      update: Effect.fn("KitchenManagerPlan.update")(function* (
        actorId: number,
        mealId: number,
        draft: MealDraft,
      ) {
        yield* asManager(actorId);
        const record = yield* checkMeal(draft);
        const updated = yield* meals.update(actorId, mealId, record).pipe(Effect.orDie);
        if (Option.isNone(updated)) return yield* mealNotFound(mealId);
        return toMeal(updated.value);
      }),

      remove: Effect.fn("KitchenManagerPlan.remove")(function* (actorId: number, mealId: number) {
        yield* asManager(actorId);
        const removed = yield* meals.remove(actorId, mealId).pipe(Effect.orDie);
        if (!removed) return yield* mealNotFound(mealId);
      }),

      suggestions: Effect.fn("KitchenManagerPlan.suggestions")(function* () {
        const waiting = yield* meals.suggestions().pipe(Effect.orDie);
        return waiting.map(toSuggestion);
      }),

      suggest: Effect.fn("KitchenManagerPlan.suggest")(function* (
        actorId: number,
        draft: SuggestionDraft,
      ) {
        const invalid = (message: string) => new SuggestionRejected({ reason: "invalid", message });
        const dish = toDishRecord(draft.dish);
        if (!dish) return yield* invalid("Suggest a recipe, or say what in a few words.");
        if (draft.day !== undefined && !isDay(draft.day))
          return yield* invalid("That isn't a day.");
        const note = draft.note?.trim();
        const made = yield* meals
          .suggest(
            actorId,
            new SuggestionDraftRecord({
              dish,
              ...(draft.day === undefined ? {} : { day: draft.day }),
              ...(note ? { note } : {}),
            }),
          )
          .pipe(Effect.orDie);
        return toSuggestion(made);
      }),

      withdraw: Effect.fn("KitchenManagerPlan.withdraw")(function* (
        actorId: number,
        suggestionId: number,
      ) {
        const waiting = yield* meals.suggestions().pipe(Effect.orDie);
        const suggestion = waiting.find((each) => each.id === suggestionId);
        if (!suggestion) return yield* suggestionNotFound(suggestionId);
        if (suggestion.createdBy !== actorId) {
          return yield* new SuggestionRejected({
            reason: "forbidden",
            message: "Only the member who made a suggestion can withdraw it.",
          });
        }
        const closed = yield* meals.closeSuggestion(suggestionId).pipe(Effect.orDie);
        if (!closed) return yield* suggestionNotFound(suggestionId);
      }),

      accept: Effect.fn("KitchenManagerPlan.accept")(function* (
        actorId: number,
        suggestionId: number,
        draft: MealDraft,
      ) {
        yield* asManager(actorId);
        const record = yield* checkMeal(draft);
        const accepted = yield* meals.accept(actorId, suggestionId, record).pipe(Effect.orDie);
        if (Option.isNone(accepted)) return yield* suggestionNotFound(suggestionId);
        return toMeal(accepted.value);
      }),

      dismiss: Effect.fn("KitchenManagerPlan.dismiss")(function* (
        actorId: number,
        suggestionId: number,
      ) {
        const actor = yield* actorOf(members, actorId);
        if (!isManager(actor)) {
          return yield* new SuggestionRejected({
            reason: "forbidden",
            message: "Only a household manager can dismiss a suggestion.",
          });
        }
        const closed = yield* meals.closeSuggestion(suggestionId).pipe(Effect.orDie);
        if (!closed) return yield* suggestionNotFound(suggestionId);
      }),
    };
  }),
);
