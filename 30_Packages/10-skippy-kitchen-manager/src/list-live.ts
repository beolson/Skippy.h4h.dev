import {
  ItemDraftRecord,
  type ItemRecord,
  KitchenAccessGroceries,
  KitchenAccessMeals,
} from "@h4hkit/skippy-kitchen-access-contract";
import {
  DuplicateItem,
  GroceryList,
  IngredientNeed,
  IngredientSuggestion,
  type ItemDraft,
  ItemNotFound,
  ItemRejected,
  KitchenManagerList,
  type LocalDate,
  Photo,
  StapleSuggestion,
  Store,
  Suggestions,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { Manager } from "@h4hkit/service-ifx";
import { DateTime, Effect, Option } from "effect";
import {
  actorOf,
  mayChange,
  photoProblem,
  quantityWords,
  tidy,
  toChanges,
  toItem,
  toUpload,
} from "./shared";

/** How many staples are offered, and over how long they are counted (FR-10). */
const stapleCount = 10;
const stapleMonths = 3;

const notFound = (id: number) =>
  new ItemNotFound({ id, message: "That item is no longer on the list." });
const invalid = (message: string) => new ItemRejected({ reason: "invalid", message });
const forbidden = () =>
  new ItemRejected({
    reason: "forbidden",
    message: "Only the member who added it, or a manager, can change this item.",
  });

/** The draft, tidied, or why it can't be kept. */
const checkDraft = (draft: ItemDraft) =>
  Effect.gen(function* () {
    const name = tidy(draft.name);
    if (!name) return yield* invalid("An item needs a name.");
    const problem = photoProblem(draft.upload);
    if (problem) return yield* invalid(problem);
    const upload = toUpload(draft.upload);
    const quantity = tidy(draft.quantity);
    const note = draft.note?.trim();
    return new ItemDraftRecord({
      name,
      ...(quantity ? { quantity } : {}),
      ...(note ? { note } : {}),
      storeIds: draft.storeIds,
      ...(upload ? { upload } : draft.photoId === undefined ? {} : { photoId: draft.photoId }),
    });
  });

/** The grocery list: adding, suggestions, shopping, checking at home, history and photos. */
export const KitchenManagerListLive = Manager.layer(
  KitchenManagerList,
  Effect.gen(function* () {
    const groceries = yield* KitchenAccessGroceries;
    const meals = yield* KitchenAccessMeals;
    const members = yield* UserAccessMembers;

    /** An item operation's result: the item, or not found. */
    const found = (itemId: number) =>
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.fail(notFound(itemId)),
          onSome: (item: ItemRecord) => Effect.succeed(toItem(item)),
        }),
      );

    /** The item, if the actor may change it (FR-5). */
    const changeable = (actorId: number, itemId: number) =>
      Effect.gen(function* () {
        const item = yield* groceries.get(itemId).pipe(Effect.orDie);
        if (Option.isNone(item)) return yield* notFound(itemId);
        const actor = yield* actorOf(members, actorId);
        if (!mayChange(actor, item.value.createdBy)) return yield* forbidden();
        return item.value;
      });

    return {
      list: Effect.fn("KitchenManagerList.list")(function* () {
        const items = yield* groceries.list().pipe(Effect.orDie);
        const stores = yield* groceries.stores().pipe(Effect.orDie);
        return new GroceryList({
          items: items.map(toItem),
          stores: stores.map((store) => new Store({ id: store.id, name: store.name })),
        });
      }),

      add: Effect.fn("KitchenManagerList.add")(function* (
        actorId: number,
        draft: ItemDraft,
        duplicate: "refuse" | "allow",
      ) {
        const record = yield* checkDraft(draft);
        const added = yield* groceries.add(actorId, record, duplicate).pipe(
          Effect.catchTag("KitchenAccessError", (error) => Effect.die(error)),
          Effect.catchTag("DuplicateName", (error) =>
            error.existing
              ? Effect.fail(
                  new DuplicateItem({
                    existing: toItem(error.existing),
                    message: `${error.existing.name} is already on the list.`,
                  }),
                )
              : Effect.die(error),
          ),
        );
        return toItem(added);
      }),

      update: Effect.fn("KitchenManagerList.update")(function* (
        actorId: number,
        itemId: number,
        draft: ItemDraft,
      ) {
        const record = yield* checkDraft(draft);
        yield* changeable(actorId, itemId);
        return yield* groceries.update(actorId, itemId, record).pipe(Effect.orDie, found(itemId));
      }),

      remove: Effect.fn("KitchenManagerList.remove")(function* (actorId: number, itemId: number) {
        yield* changeable(actorId, itemId);
        const removed = yield* groceries.remove(actorId, itemId).pipe(Effect.orDie);
        if (!removed) return yield* notFound(itemId);
      }),

      suggest: Effect.fn("KitchenManagerList.suggest")(function* (today: LocalDate) {
        const since = DateTime.subtract(yield* DateTime.now, { months: stapleMonths });
        const staples = yield* groceries.staples(since, stapleCount).pipe(Effect.orDie);
        const upcoming = yield* meals.upcoming(today).pipe(Effect.orDie);
        const listed = new Set(
          (yield* groceries.list().pipe(Effect.orDie)).map((item) => item.productId),
        );

        // Each ingredient once, with every meal that needs it (FR-11).
        const byProduct = new Map<number, { name: string; needs: Array<IngredientNeed> }>();
        for (const meal of upcoming) {
          for (const dish of meal.dishes) {
            for (const ingredient of dish.ingredients) {
              const entry = byProduct.get(ingredient.productId) ?? {
                name: ingredient.name,
                needs: [],
              };
              const quantity = quantityWords(ingredient.quantity, ingredient.unit?.name);
              entry.needs.push(
                new IngredientNeed({
                  ...(quantity === undefined ? {} : { quantity }),
                  dish: dish.name,
                  day: meal.day,
                  ...(meal.name === undefined ? {} : { meal: meal.name }),
                }),
              );
              byProduct.set(ingredient.productId, entry);
            }
          }
        }
        return new Suggestions({
          staples: staples.map(
            (item) =>
              new StapleSuggestion({ item: toItem(item), onList: listed.has(item.productId) }),
          ),
          ingredients: [...byProduct.entries()]
            .map(
              ([productId, entry]) =>
                new IngredientSuggestion({
                  name: entry.name,
                  needs: entry.needs,
                  onList: listed.has(productId),
                }),
            )
            .sort((a, b) => a.name.localeCompare(b.name)),
        });
      }),

      addStaple: Effect.fn("KitchenManagerList.addStaple")(function* (
        actorId: number,
        boughtItemId: number,
      ) {
        return yield* groceries.copy(actorId, boughtItemId).pipe(Effect.orDie, found(boughtItemId));
      }),

      checkOff: Effect.fn("KitchenManagerList.checkOff")(function* (
        actorId: number,
        itemId: number,
      ) {
        return yield* groceries.checkOff(actorId, itemId).pipe(Effect.orDie, found(itemId));
      }),

      uncheck: Effect.fn("KitchenManagerList.uncheck")(function* (actorId: number, itemId: number) {
        return yield* groceries.uncheck(actorId, itemId).pipe(Effect.orDie, found(itemId));
      }),

      markNotFound: Effect.fn("KitchenManagerList.markNotFound")(function* (
        actorId: number,
        itemId: number,
        storeId: Option.Option<number>,
      ) {
        return yield* groceries
          .markNotFound(actorId, itemId, storeId)
          .pipe(Effect.orDie, found(itemId));
      }),

      clearNotFound: Effect.fn("KitchenManagerList.clearNotFound")(function* (
        actorId: number,
        itemId: number,
      ) {
        return yield* groceries.clearNotFound(actorId, itemId).pipe(Effect.orDie, found(itemId));
      }),

      confirm: Effect.fn("KitchenManagerList.confirm")(function* (
        actorId: number,
        itemIds: ReadonlyArray<number>,
      ) {
        yield* groceries.confirm(actorId, itemIds).pipe(Effect.orDie);
      }),

      markWrong: Effect.fn("KitchenManagerList.markWrong")(function* (
        actorId: number,
        itemId: number,
        reason: string,
      ) {
        const why = tidy(reason);
        if (!why) return yield* invalid("Say what was wrong, so the next shopper knows.");
        return yield* groceries.markWrong(actorId, itemId, why).pipe(Effect.orDie, found(itemId));
      }),

      history: Effect.fn("KitchenManagerList.history")(function* (itemId: number) {
        const versions = yield* groceries.history(itemId).pipe(Effect.orDie);
        if (versions.length === 0) return yield* notFound(itemId);
        return toChanges(versions);
      }),

      photo: Effect.fn("KitchenManagerList.photo")(function* (photoId: number) {
        const photo = yield* groceries.photo(photoId).pipe(Effect.orDie);
        return Option.map(
          photo,
          (found) => new Photo({ contentType: found.contentType, bytes: found.bytes }),
        );
      }),
    };
  }),
);
