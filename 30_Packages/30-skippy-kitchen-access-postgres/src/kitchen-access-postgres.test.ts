/** Needs `DB_URI` (for example from a running `just dev`); skipped without it. */
import { fileURLToPath } from "node:url";
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { DatabaseUtilityPostgres } from "@h4hkit/skippy-database-utility-postgres";
import {
  DishDraftRecord,
  IngredientDraftRecord,
  ItemDraftRecord,
  KitchenAccessGroceries,
  KitchenAccessMeals,
  KitchenAccessRecipes,
  MealDraftRecord,
  PhotoUploadRecord,
  RecipeDraftRecord,
  RecipePhotoDraftRecord,
  ReviewRecord,
  SectionDraftRecord,
  SuggestionDraftRecord,
} from "@h4hkit/skippy-kitchen-access-contract";
import { StorageUtility, type StoredObject } from "@h4hkit/skippy-storage-utility-contract";
import { Utility } from "@h4hkit/service-ifx";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { DateTime, Effect, Layer, Option } from "effect";
import { expect, test } from "vite-plus/test";
import {
  KitchenAccessGroceriesPostgres,
  KitchenAccessMealsPostgres,
  KitchenAccessRecipesPostgres,
} from "./index";
import { nameKey } from "./shared";

/** The bucket, in memory: this package must not depend on a storage implementation. */
const objects = new Map<string, StoredObject>();
const StorageStub = Utility.succeed(StorageUtility, {
  migrate: () => Effect.void,
  put: (key, object) => Effect.sync(() => void objects.set(key, object)),
  get: (key) => Effect.succeed(Option.fromNullishOr(objects.get(key))),
});

const userMigrations = fileURLToPath(
  new URL("../../30-skippy-user-access-postgres/drizzle", import.meta.url),
);

const Kitchen = Layer.mergeAll(
  KitchenAccessGroceriesPostgres,
  KitchenAccessRecipesPostgres,
  KitchenAccessMealsPostgres,
).pipe(Layer.provide(StorageStub), Layer.provideMerge(DatabaseUtilityPostgres));

const skip = process.env["DB_URI"] === undefined;
/** The database outlives a run: every name is made unique to it. */
const run = Math.random().toString(36).slice(2, 8);
const unique = (name: string) => `${run} ${name}`;

const prepare = Effect.gen(function* () {
  const { drizzle: db } = yield* DatabaseUtility;
  yield* migrate(db, { migrationsFolder: userMigrations, migrationsSchema: "user" });
  yield* (yield* KitchenAccessGroceries).migrate();
  const member = (name: string) =>
    Effect.map(
      db.execute(
        sql`insert into "user".members (display_name, color) values (${name}, 'teal') returning id`,
      ),
      (result) => Number(result.rows[0]?.id),
    );
  return { db, ann: yield* member("Ann"), ben: yield* member("Ben") };
});

const runTest = <A, E>(
  effect: Effect.Effect<
    A,
    E,
    KitchenAccessGroceries | KitchenAccessRecipes | KitchenAccessMeals | DatabaseUtility
  >,
) => Effect.runPromise(effect.pipe(Effect.provide(Kitchen)));

const item = (name: string, more: Partial<ConstructorParameters<typeof ItemDraftRecord>[0]> = {}) =>
  new ItemDraftRecord({ name, storeIds: [], ...more });

test("names match ignoring case and plurals", () => {
  expect(nameKey("Onions")).toBe(nameKey("onion"));
  expect(nameKey(" Cherry  Tomatoes ")).toBe(nameKey("cherry tomato"));
  expect(nameKey("Berries")).toBe(nameKey("berry"));
  expect(nameKey("Cookies")).toBe(nameKey("cookie"));
  expect(nameKey("Boxes")).toBe(nameKey("box"));
  expect(nameKey("Glass")).toBe("glass");
  expect(nameKey("Hummus")).toBe("hummus");
});

test.skipIf(skip)(
  "the list: adding, duplicates, shopping, checking at home and history",
  async () => {
    await runTest(
      Effect.gen(function* () {
        const { db, ann, ben } = yield* prepare;
        const groceries = yield* KitchenAccessGroceries;

        // Stores (FR-14), with unique names.
        const shop = yield* groceries.addStore(ann, unique("Shop"));
        const market = yield* groceries.addStore(ann, unique("Market"));
        const taken = yield* Effect.flip(groceries.addStore(ann, unique("Shop")));
        expect(taken._tag).toBe("DuplicateName");
        const renamed = yield* groceries.renameStore(ann, market.id, unique("Farmers market"));
        expect(Option.getOrThrow(renamed).name).toBe(unique("Farmers market"));

        // Adding, with a photo (FR-2, 3).
        const onions = yield* groceries.add(
          ann,
          item(unique("Onions"), {
            quantity: "2",
            note: " red ",
            storeIds: [shop.id, market.id],
            upload: new PhotoUploadRecord({
              contentType: "image/jpeg",
              bytes: new Uint8Array([7]),
            }),
          }),
          "refuse",
        );
        expect(onions).toMatchObject({
          state: "to_get",
          quantity: "2",
          note: "red",
          createdBy: ann,
        });
        expect(onions.storeIds).toEqual([shop.id, market.id].sort((a, b) => a - b));
        const photo = yield* groceries.photo(onions.photoId!);
        expect(Option.getOrThrow(photo)).toMatchObject({
          contentType: "image/jpeg",
          bytes: new Uint8Array([7]),
        });

        // The same name, in another case and the singular, is a duplicate (FR-4); allowed on request.
        const duplicate = yield* Effect.flip(
          groceries.add(ben, item(unique("onion").toUpperCase()), "refuse"),
        );
        expect(duplicate).toMatchObject({ _tag: "DuplicateName", existing: { id: onions.id } });
        const second = yield* groceries.add(ben, item(unique("onion")), "allow");
        expect(second.productId).toBe(onions.productId);

        // Editing makes a version; the list shows both.
        const edited = yield* groceries.update(
          ann,
          onions.id,
          item(unique("Onions"), { quantity: "3", storeIds: [shop.id], photoId: onions.photoId! }),
        );
        expect(Option.getOrThrow(edited)).toMatchObject({
          version: 2,
          quantity: "3",
          storeIds: [shop.id],
          photoId: onions.photoId!,
        });
        const listed = (yield* groceries.list()).filter(
          (each) => each.productId === onions.productId,
        );
        expect(listed.map((each) => each.id)).toEqual([onions.id, second.id]);

        // Couldn't find (FR-18), then checked off twice at once: once only (FR-21).
        const notFound = yield* groceries.markNotFound(ben, onions.id, Option.some(shop.id));
        expect(Option.getOrThrow(notFound)).toMatchObject({ notFoundStoreId: shop.id });
        const [first, again] = yield* Effect.all(
          [groceries.checkOff(ann, onions.id), groceries.checkOff(ben, onions.id)],
          { concurrency: 2 },
        );
        expect(Option.getOrThrow(first).state).toBe("in_cart");
        expect(Option.getOrThrow(again).state).toBe("in_cart");
        const checked = Option.getOrThrow(yield* groceries.get(onions.id));
        expect(checked).toMatchObject({ version: 4, state: "in_cart" });
        expect(checked.notFoundAt).toBeUndefined();

        // Unchecking, and checking off again.
        expect(Option.getOrThrow(yield* groceries.uncheck(ann, onions.id)).state).toBe("to_get");
        yield* groceries.checkOff(ann, onions.id);

        // Wrong one at home (FR-23): back to get, with the reason, until it is next checked off.
        const wrong = Option.getOrThrow(yield* groceries.markWrong(ben, onions.id, "Not red"));
        expect(wrong).toMatchObject({ state: "to_get", wrongReason: "Not red" });
        const rechecked = Option.getOrThrow(yield* groceries.checkOff(ann, onions.id));
        expect(rechecked.wrongReason).toBeUndefined();

        // Confirmed (FR-22): bought, and off the list.
        yield* groceries.confirm(ann, [onions.id, second.id]);
        expect(Option.getOrThrow(yield* groceries.get(onions.id)).state).toBe("bought");
        expect(Option.getOrThrow(yield* groceries.get(second.id)).state).toBe("to_get");
        expect((yield* groceries.list()).some((each) => each.id === onions.id)).toBe(false);

        // In the cart for over 24 hours reads as bought (FR-24).
        yield* groceries.checkOff(ann, second.id);
        yield* db.execute(
          sql`update kitchen.grocery_items set checked_at = now() - interval '25 hours' where root_item_id = ${second.id}`,
        );
        expect(Option.getOrThrow(yield* groceries.get(second.id)).state).toBe("bought");
        expect((yield* groceries.list()).some((each) => each.id === second.id)).toBe(false);

        // History (FR-41): every version, oldest first, with who made it.
        const history = yield* groceries.history(onions.id);
        expect(history.map((each) => each.state)).toEqual([
          "to_get",
          "to_get",
          "to_get",
          "in_cart",
          "to_get",
          "in_cart",
          "to_get",
          "in_cart",
          "bought",
        ]);
        expect(history[0]).toMatchObject({ updatedBy: ann, quantity: "2" });
        expect(history[2]).toMatchObject({ updatedBy: ben, notFoundStore: shop.name });
        expect(history[6]).toMatchObject({ updatedBy: ben, wrongReason: "Not red" });

        // Staples: most bought first, each as its latest purchase (FR-9, 10).
        const since = DateTime.subtract(yield* DateTime.now, { days: 90 });
        const staples = yield* groceries.staples(since, 1000);
        const staple = staples.find((each) => each.productId === onions.productId)!;
        expect(staple.state).toBe("bought");
        const copied = Option.getOrThrow(yield* groceries.copy(ben, staple.id));
        expect(copied).toMatchObject({
          state: "to_get",
          productId: onions.productId,
          createdBy: ben,
        });
        expect(copied.id).not.toBe(staple.id);

        // Removing a store takes its tag off; the item stays (FR-14).
        expect(yield* groceries.removeStore(ann, shop.id)).toBe(true);
        const untagged = Option.getOrThrow(yield* groceries.get(copied.id));
        expect(untagged.storeIds).not.toContain(shop.id);

        // Removing an item (FR-5): gone from the list and from get.
        expect(yield* groceries.remove(ann, copied.id)).toBe(true);
        expect(Option.isNone(yield* groceries.get(copied.id))).toBe(true);
        expect(yield* groceries.remove(ann, copied.id)).toBe(false);
        expect(Option.isNone(yield* groceries.checkOff(ann, 987654321))).toBe(true);
      }),
    );
  },
  60_000,
);

test.skipIf(skip)(
  "recipes and the meal plan",
  async () => {
    await runTest(
      Effect.gen(function* () {
        const { ann, ben } = yield* prepare;
        const recipes = yield* KitchenAccessRecipes;
        const plan = yield* KitchenAccessMeals;
        // A day of this run's own, far ahead: the database is shared, and its meals stay off the
        // household's calendar.
        const base = Date.UTC(2100, 0, 1) + Math.floor(Math.random() * 36_500) * 86_400_000;
        const today = new Date(base).toISOString().slice(0, 10);
        const later = new Date(base + 3 * 86_400_000).toISOString().slice(0, 10);

        // A recipe with only a name and a link (FR-25), then filled in.
        const tacos = yield* recipes.add(
          ann,
          new RecipeDraftRecord({
            name: unique("Tacos"),
            url: "https://example.com/tacos",
            photos: [
              new RecipePhotoDraftRecord({
                upload: new PhotoUploadRecord({
                  contentType: "image/png",
                  bytes: new Uint8Array([1]),
                }),
              }),
            ],
            sections: [],
          }),
        );
        expect(tacos).toMatchObject({
          name: unique("Tacos"),
          url: "https://example.com/tacos",
          createdBy: ann,
        });
        expect(tacos.photoIds).toHaveLength(1);
        const [summary] = yield* recipes.find(unique("tacos"));
        expect(summary).toMatchObject({ id: tacos.id, filledIn: false, up: 0, down: 0 });

        // Units start with the common ones; a manager's new one is added once (FR-26, 42).
        const cup = (yield* recipes.units()).find((unit) => unit.name === "cup");
        expect(cup).toBeDefined();
        const handful = yield* recipes.addUnit(ann, unique("handful"));
        expect((yield* recipes.units()).map((unit) => unit.name)).toContain(unique("handful"));
        expect((yield* Effect.flip(recipes.addUnit(ben, unique("handful"))))._tag).toBe(
          "DuplicateName",
        );

        const filled = Option.getOrThrow(
          yield* recipes.update(
            ann,
            tacos.id,
            new RecipeDraftRecord({
              name: unique("Tacos"),
              photos: [new RecipePhotoDraftRecord({ photoId: tacos.photoIds[0]! })],
              sections: [
                // A part with ingredients and steps, one with only ingredients, one with only steps.
                new SectionDraftRecord({
                  name: "Filling",
                  ingredients: [
                    new IngredientDraftRecord({
                      name: unique("Onions"),
                      quantity: 1.5,
                      unitId: cup!.id,
                    }),
                    new IngredientDraftRecord({ name: " ", quantity: 2 }),
                    new IngredientDraftRecord({ name: unique("Cilantro"), unitId: handful.id }),
                  ],
                  steps: ["Chop", " ", "Fry"],
                }),
                new SectionDraftRecord({
                  name: "To serve",
                  ingredients: [
                    new IngredientDraftRecord({ name: unique("Tortillas"), quantity: 8 }),
                  ],
                  steps: [],
                }),
                new SectionDraftRecord({ ingredients: [], steps: ["Serve"] }),
              ],
            }),
          ),
        );
        expect(filled.url).toBeUndefined();
        expect(filled.photoIds).toEqual(tacos.photoIds);
        expect(
          filled.sections.map((section) => [
            section.name,
            section.ingredients.map((each) => [each.name, each.quantity, each.unit?.name]),
            section.steps,
          ]),
        ).toEqual([
          [
            "Filling",
            [
              [unique("Onions"), 1.5, "cup"],
              [unique("Cilantro"), undefined, unique("handful")],
            ],
            ["Chop", "Fry"],
          ],
          ["To serve", [[unique("Tortillas"), 8, undefined]], []],
          [undefined, [], ["Serve"]],
        ]);

        // Two recipes can't share a name (FR-25: named by their dish).
        const same = yield* Effect.flip(
          recipes.add(
            ben,
            new RecipeDraftRecord({
              name: unique("taco"),
              photos: [],
              sections: [],
            }),
          ),
        );
        expect(same._tag).toBe("DuplicateName");

        // Reviews: one per member, changed or removed (FR-28, 29).
        yield* recipes.review(ann, tacos.id, new ReviewRecord({ thumb: "up" }));
        yield* recipes.review(ben, tacos.id, new ReviewRecord({ thumb: "up", comment: "Yum" }));
        const changed = Option.getOrThrow(
          yield* recipes.review(
            ben,
            tacos.id,
            new ReviewRecord({ thumb: "down", comment: "Too spicy" }),
          ),
        );
        expect(changed.reviews.map((each) => [each.memberId, each.thumb, each.comment])).toEqual([
          [ann, "up", undefined],
          [ben, "down", "Too spicy"],
        ]);
        const [counted] = yield* recipes.find(unique("Tacos"));
        expect(counted).toMatchObject({ up: 1, down: 1, filledIn: true });
        expect(Option.getOrThrow(yield* recipes.removeReview(ann, tacos.id)).reviews).toHaveLength(
          1,
        );

        // A dinner with the recipe and plain words, and a named meal (FR-33, 34).
        const dinner = yield* plan.add(
          ann,
          new MealDraftRecord({
            day: later,
            dishes: [
              new DishDraftRecord({ recipeId: tacos.id }),
              new DishDraftRecord({ words: unique("Salad") }),
            ],
          }),
        );
        expect(dinner.dishes.map((each) => [each.name, each.recipeId])).toEqual([
          [unique("Tacos"), tacos.id],
          [unique("Salad"), undefined],
        ]);
        const brunch = yield* plan.add(
          ann,
          new MealDraftRecord({
            day: today,
            name: "Birthday brunch",
            dishes: [new DishDraftRecord({ words: "Leftovers" })],
          }),
        );
        const week = yield* plan.list(today, later);
        expect(week.map((each) => each.id)).toEqual(expect.arrayContaining([dinner.id, brunch.id]));

        // Upcoming meals carry their recipes' ingredients, every part's, in order (FR-8, 11).
        const upcoming = (yield* plan.upcoming(today)).find((each) => each.mealId === dinner.id)!;
        expect(upcoming.dishes[0]!.ingredients.map((each) => [each.name, each.unit?.name])).toEqual(
          [
            [unique("Onions"), "cup"],
            [unique("Cilantro"), unique("handful")],
            [unique("Tortillas"), undefined],
          ],
        );
        expect(
          Option.getOrThrow(yield* recipes.get(tacos.id, today)).upcoming.map(
            (each) => each.mealId,
          ),
        ).toEqual([dinner.id]);

        // Moved (FR-35), then the recipe removed: the meal keeps its name (FR-31).
        const moved = Option.getOrThrow(
          yield* plan.update(
            ann,
            dinner.id,
            new MealDraftRecord({
              day: today,
              dishes: [new DishDraftRecord({ recipeId: tacos.id })],
            }),
          ),
        );
        expect(moved).toMatchObject({ day: today });
        expect(yield* recipes.remove(ann, tacos.id)).toBe(true);
        const [kept] = yield* plan
          .list(today, today)
          .pipe(Effect.map((meals) => meals.filter((each) => each.id === dinner.id)));
        expect(kept!.dishes).toEqual([expect.objectContaining({ name: unique("Tacos") })]);
        expect(kept!.dishes[0]!.recipeId).toBeUndefined();
        expect(Option.isNone(yield* recipes.get(tacos.id, today))).toBe(true);

        // Suggestions (FR-37, 38): made, listed, accepted in one step, or closed.
        const idea = yield* plan.suggest(
          ben,
          new SuggestionDraftRecord({
            dish: new DishDraftRecord({ words: unique("Pizza") }),
            day: later,
            note: "Friday?",
          }),
        );
        expect(idea).toMatchObject({ createdBy: ben, day: later, note: "Friday?" });
        expect((yield* plan.suggestions()).map((each) => each.id)).toContain(idea.id);
        const accepted = yield* plan.accept(
          ann,
          idea.id,
          new MealDraftRecord({
            day: later,
            dishes: [new DishDraftRecord({ words: unique("Pizza") })],
          }),
        );
        expect(Option.getOrThrow(accepted).dishes[0]!.dishId).toBe(idea.dish.dishId);
        expect((yield* plan.suggestions()).map((each) => each.id)).not.toContain(idea.id);
        expect(
          Option.isNone(
            yield* plan.accept(ann, idea.id, new MealDraftRecord({ day: later, dishes: [] })),
          ),
        ).toBe(true);
        const other = yield* plan.suggest(
          ben,
          new SuggestionDraftRecord({ dish: new DishDraftRecord({ words: "Soup" }) }),
        );
        expect(yield* plan.closeSuggestion(other.id)).toBe(true);
        expect(yield* plan.closeSuggestion(other.id)).toBe(false);

        expect(yield* plan.remove(ann, brunch.id)).toBe(true);
        expect(
          Option.isNone(
            yield* plan.update(ann, brunch.id, new MealDraftRecord({ day: today, dishes: [] })),
          ),
        ).toBe(true);
      }),
    );
  },
  60_000,
);
