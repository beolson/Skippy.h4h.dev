import {
  DishRecord,
  DuplicateName,
  IngredientRecord,
  ItemRecord,
  ItemVersionRecord,
  KitchenAccessGroceries,
  KitchenAccessMeals,
  KitchenAccessRecipes,
  MealRecord,
  RecipeRecord,
  RecipeSummaryRecord,
  StoreRecord,
  SuggestionRecord,
  UpcomingDishRecord,
  UnitRecord,
  UpcomingMealRecord,
} from "@h4hkit/skippy-kitchen-access-contract";
import {
  DishDraft,
  IngredientDraft,
  ItemDraft,
  KitchenManagerList,
  KitchenManagerPlan,
  KitchenManagerRecipes,
  KitchenManagerStores,
  MealDraft,
  PhotoUpload,
  RecipeDraft,
  RecipeSectionDraft,
  SuggestionDraft,
} from "@h4hkit/skippy-kitchen-manager-contract";
import { MemberRecord, UserAccessMembers } from "@h4hkit/skippy-user-access-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { DateTime, Effect, Layer, Option } from "effect";
import { expect, test } from "vite-plus/test";
import {
  KitchenManagerListLive,
  KitchenManagerPlanLive,
  KitchenManagerRecipesLive,
  KitchenManagerStoresLive,
} from "./index";

// Stand-ins for the access packages, which this package must not depend on. ---------------------

const at = DateTime.makeUnsafe("2026-12-01T10:00:00Z");
const ANN = 1; // a manager
const BEN = 2; // a member
const GONE = 3; // removed from the household

const member = (id: number, role: "manager" | "member", status: "active" | "removed" = "active") =>
  new MemberRecord({ id, displayName: `m${id}`, color: "teal", role, status });
const household = [
  member(ANN, "manager"),
  member(BEN, "member"),
  member(GONE, "manager", "removed"),
];

const unused = () => Effect.die("not used here");
const stub = <S extends object>(partial: Partial<S>) =>
  new Proxy(partial, {
    get: (target, key) => (target as Record<PropertyKey, unknown>)[key] ?? unused,
  }) as S;

const Members = ResourceAccess.succeed(
  UserAccessMembers,
  stub<UserAccessMembers["Service"]>({
    get: (id) => Effect.succeed(Option.fromUndefinedOr(household.find((m) => m.id === id))),
  }),
);

const item = (id: number, fields: Partial<ConstructorParameters<typeof ItemRecord>[0]> = {}) =>
  new ItemRecord({
    id,
    version: 1,
    productId: id,
    name: `Item ${id}`,
    state: "to_get",
    storeIds: [],
    createdAt: at,
    createdBy: BEN,
    updatedAt: at,
    ...fields,
  });

const version = (
  n: number,
  fields: Partial<ConstructorParameters<typeof ItemVersionRecord>[0]> = {},
) =>
  new ItemVersionRecord({
    version: n,
    deleted: false,
    name: "Milk",
    state: "to_get",
    stores: [],
    updatedAt: DateTime.add(at, { minutes: n }),
    updatedBy: n % 2 === 0 ? ANN : BEN,
    ...fields,
  });

/** The list's items, and what the access was asked to do. */
const groceriesStub = (items: Array<ItemRecord>, calls: Array<string> = []) =>
  ResourceAccess.succeed(
    KitchenAccessGroceries,
    stub<KitchenAccessGroceries["Service"]>({
      list: () => Effect.succeed(items),
      stores: () => Effect.succeed([new StoreRecord({ id: 9, name: "Shop" })]),
      get: (id) => Effect.succeed(Option.fromUndefinedOr(items.find((each) => each.id === id))),
      add: (actorId, draft, duplicate) => {
        calls.push(`add ${draft.name} ${duplicate}`);
        const existing = items.find((each) => each.name.toLowerCase() === draft.name.toLowerCase());
        return existing && duplicate === "refuse"
          ? Effect.fail(new DuplicateName({ name: draft.name, existing }))
          : Effect.succeed(item(100, { name: draft.name, createdBy: actorId }));
      },
      update: (_actorId, id, draft) => {
        calls.push(`update ${id} ${draft.name}`);
        return Effect.succeed(Option.some(item(id, { name: draft.name })));
      },
      remove: (_actorId, id) => {
        calls.push(`remove ${id}`);
        return Effect.succeed(items.some((each) => each.id === id));
      },
      checkOff: (_actorId, id) =>
        Effect.succeed(
          Option.map(Option.fromUndefinedOr(items.find((each) => each.id === id)), (found) =>
            item(found.id, { state: "in_cart" }),
          ),
        ),
      markWrong: (_actorId, id, reason) =>
        Effect.succeed(Option.some(item(id, { wrongReason: reason }))),
      staples: () =>
        Effect.succeed([
          item(50, { productId: 1, name: "Item 1", state: "bought" }),
          item(51, { productId: 77, state: "bought" }),
        ]),
      history: (id) =>
        Effect.succeed(
          id !== 1
            ? []
            : [
                version(1, { quantity: "1" }),
                version(2, { quantity: "2", stores: [new StoreRecord({ id: 9, name: "Shop" })] }),
                version(3, {
                  quantity: "2",
                  stores: [new StoreRecord({ id: 9, name: "Shop" })],
                  notFoundAt: at,
                  notFoundStore: "Shop",
                }),
                version(4, { quantity: "2", state: "in_cart" }),
                version(5, { quantity: "2", wrongReason: "Skim" }),
                version(6, { quantity: "2", state: "in_cart" }),
                version(7, { quantity: "2", state: "bought" }),
              ],
        ),
    }),
  );

const upcomingMeal = (
  mealId: number,
  day: string,
  dish: string,
  ingredients: Array<[number, string, (number | undefined)?, string?]>,
) =>
  new UpcomingMealRecord({
    mealId,
    day,
    dishes: [
      new UpcomingDishRecord({
        name: dish,
        ingredients: ingredients.map(
          ([productId, name, quantity, unit]) =>
            new IngredientRecord({
              productId,
              name,
              ...(quantity === undefined ? {} : { quantity }),
              ...(unit === undefined ? {} : { unit: new UnitRecord({ id: 1, name: unit }) }),
            }),
        ),
      }),
    ],
  });

const suggestionOf = (id: number, createdBy: number) =>
  new SuggestionRecord({
    id,
    dish: new DishRecord({ dishId: 1, name: "Pizza" }),
    createdAt: at,
    createdBy,
  });

const mealsStub = (calls: Array<string> = []) =>
  ResourceAccess.succeed(
    KitchenAccessMeals,
    stub<KitchenAccessMeals["Service"]>({
      upcoming: () =>
        Effect.succeed([
          upcomingMeal(1, "2026-12-01", "Tacos", [
            [1, "Item 1", 1],
            [20, "Onions", 1.5, "cup"],
          ]),
          upcomingMeal(2, "2026-12-03", "Soup", [[20, "Onions", undefined, "pinch"]]),
        ]),
      list: () => Effect.succeed([]),
      add: (_actorId, draft) => {
        calls.push(`add ${draft.day}`);
        return Effect.succeed(
          new MealRecord({
            id: 5,
            day: draft.day,
            dishes: [new DishRecord({ dishId: 1, name: "Pizza" })],
          }),
        );
      },
      update: () => Effect.succeed(Option.none()),
      suggestions: () => Effect.succeed([suggestionOf(7, BEN)]),
      suggest: (actorId) => Effect.succeed(suggestionOf(8, actorId)),
      accept: (_actorId, id) =>
        Effect.succeed(
          id === 7
            ? Option.some(new MealRecord({ id: 6, day: "2030-01-07", dishes: [] }))
            : Option.none(),
        ),
      closeSuggestion: (id) => {
        calls.push(`close ${id}`);
        return Effect.succeed(id === 7);
      },
    }),
  );

const recipe = (id: number, createdBy: number) =>
  new RecipeRecord({
    id,
    dishId: id,
    name: `Recipe ${id}`,
    photoIds: [],
    sections: [],
    reviews: [],
    upcoming: [],
    createdAt: at,
    createdBy,
    updatedAt: at,
  });

const recipesStub = (calls: Array<string> = []) =>
  ResourceAccess.succeed(
    KitchenAccessRecipes,
    stub<KitchenAccessRecipes["Service"]>({
      find: () =>
        Effect.succeed([
          new RecipeSummaryRecord({ id: 1, name: "Recipe 1", up: 2, down: 1, filledIn: true }),
        ]),
      get: (id) => Effect.succeed(id === 1 ? Option.some(recipe(1, BEN)) : Option.none()),
      add: (_actorId, draft) =>
        draft.name === "Taken"
          ? Effect.fail(new DuplicateName({ name: "Taken" }))
          : Effect.succeed(recipe(2, ANN)),
      update: (_actorId, id) => {
        calls.push(`update ${id}`);
        return Effect.succeed(Option.some(recipe(id, BEN)));
      },
      remove: (_actorId, id) => {
        calls.push(`remove ${id}`);
        return Effect.succeed(true);
      },
      units: () => Effect.succeed([new UnitRecord({ id: 3, name: "cup" })]),
      addUnit: (_actorId, name) => {
        calls.push(`addUnit ${name}`);
        return name === "cup"
          ? Effect.fail(new DuplicateName({ name }))
          : Effect.succeed(new UnitRecord({ id: 4, name }));
      },
    }),
  );

const run = <A, E>(
  effect: Effect.Effect<
    A,
    E,
    KitchenManagerList | KitchenManagerStores | KitchenManagerRecipes | KitchenManagerPlan
  >,
  options: { items?: Array<ItemRecord>; calls?: Array<string> } = {},
) =>
  Effect.runPromise(
    effect.pipe(
      Effect.provide(
        Layer.mergeAll(
          KitchenManagerListLive,
          KitchenManagerStoresLive,
          KitchenManagerRecipesLive,
          KitchenManagerPlanLive,
        ).pipe(
          Layer.provide([
            Members,
            groceriesStub(options.items ?? [], options.calls),
            mealsStub(options.calls),
            recipesStub(options.calls),
          ]),
        ),
      ),
    ),
  );

const draft = (name: string, more: Partial<ConstructorParameters<typeof ItemDraft>[0]> = {}) =>
  new ItemDraft({ name, storeIds: [], ...more });

// The list ---------------------------------------------------------------------------------------

test("an item needs a name, and a photo must be an image of at most 10 MB (FR-2)", async () => {
  const blank = await run(
    KitchenManagerList.use((m) => Effect.flip(m.add(BEN, draft("  "), "refuse"))),
  );
  expect(blank).toMatchObject({ _tag: "ItemRejected", reason: "invalid" });
  const pdf = await run(
    KitchenManagerList.use((m) =>
      Effect.flip(
        m.add(
          BEN,
          draft("Milk", {
            upload: new PhotoUpload({ contentType: "application/pdf", bytes: new Uint8Array([1]) }),
          }),
          "refuse",
        ),
      ),
    ),
  );
  expect(pdf).toMatchObject({ _tag: "ItemRejected", message: "A photo must be an image." });
  const huge = await run(
    KitchenManagerList.use((m) =>
      Effect.flip(
        m.add(
          BEN,
          draft("Milk", {
            upload: new PhotoUpload({
              contentType: "image/jpeg",
              bytes: new Uint8Array(10 * 1024 * 1024 + 1),
            }),
          }),
          "refuse",
        ),
      ),
    ),
  );
  expect(huge).toMatchObject({ _tag: "ItemRejected", message: "A photo can be at most 10 MB." });
});

test("a name already on the list shows the existing item; a second can be added (FR-4)", async () => {
  const calls: Array<string> = [];
  const items = [item(1, { name: "Milk" })];
  const duplicate = await run(
    KitchenManagerList.use((m) => Effect.flip(m.add(ANN, draft(" milk "), "refuse"))),
    { items, calls },
  );
  expect(duplicate).toMatchObject({ _tag: "DuplicateItem", existing: { id: 1, name: "Milk" } });
  const second = await run(
    KitchenManagerList.use((m) => m.add(ANN, draft("milk"), "allow")),
    { items, calls },
  );
  expect(second).toMatchObject({ id: 100, addedBy: ANN });
  expect(calls).toEqual(["add milk refuse", "add milk allow"]);
});

test("members change only their own items; managers any (FR-5)", async () => {
  const calls: Array<string> = [];
  const items = [item(1, { createdBy: BEN }), item(2, { createdBy: ANN })];
  const own = await run(
    KitchenManagerList.use((m) => m.update(BEN, 1, draft("Oat milk"))),
    { items, calls },
  );
  expect(own.name).toBe("Oat milk");
  const others = await run(
    KitchenManagerList.use((m) => Effect.flip(m.remove(BEN, 2))),
    { items, calls },
  );
  expect(others).toMatchObject({ _tag: "ItemRejected", reason: "forbidden" });
  await run(
    KitchenManagerList.use((m) => m.remove(ANN, 1)),
    { items, calls },
  );
  const removedMember = await run(
    KitchenManagerList.use((m) => Effect.flip(m.remove(GONE, 1))),
    { items, calls },
  );
  expect(removedMember).toMatchObject({ reason: "forbidden" });
  const missing = await run(
    KitchenManagerList.use((m) => Effect.flip(m.update(ANN, 99, draft("x")))),
    { items, calls },
  );
  expect(missing._tag).toBe("ItemNotFound");
  expect(calls).toEqual(["update 1 Oat milk", "remove 1"]);
});

test("suggestions: staples and each ingredient once with every need, marked when on the list (FR-8–12)", async () => {
  const suggestions = await run(
    KitchenManagerList.use((m) => m.suggest("2026-12-01")),
    {
      items: [item(1, { productId: 1 })],
    },
  );
  expect(suggestions.staples.map((each) => [each.item.id, each.onList])).toEqual([
    [50, true],
    [51, false],
  ]);
  expect(
    suggestions.ingredients.map((each) => [
      each.name,
      each.onList,
      each.needs.map((n) => `${n.quantity} for ${n.dish} (${n.day})`),
    ]),
  ).toEqual([
    ["Item 1", true, ["1 for Tacos (2026-12-01)"]],
    ["Onions", false, ["1.5 cup for Tacos (2026-12-01)", "pinch for Soup (2026-12-03)"]],
  ]);
});

test("checking off a missing item fails; a wrong one needs a reason (FR-17, 23)", async () => {
  const items = [item(1)];
  expect(
    (
      await run(
        KitchenManagerList.use((m) => m.checkOff(BEN, 1)),
        { items },
      )
    ).state,
  ).toBe("in_cart");
  const gone = await run(
    KitchenManagerList.use((m) => Effect.flip(m.checkOff(BEN, 2))),
    { items },
  );
  expect(gone._tag).toBe("ItemNotFound");
  const noReason = await run(
    KitchenManagerList.use((m) => Effect.flip(m.markWrong(BEN, 1, "  "))),
    { items },
  );
  expect(noReason).toMatchObject({ _tag: "ItemRejected", reason: "invalid" });
  expect(
    (
      await run(
        KitchenManagerList.use((m) => m.markWrong(BEN, 1, " Skim ")),
        { items },
      )
    ).wrongReason,
  ).toBe("Skim");
});

test("an item's history names each change, newest first (FR-41)", async () => {
  const changes = await run(KitchenManagerList.use((m) => m.history(1)));
  expect(changes.map((each) => [each.version, each.kind, each.detail, each.by])).toEqual([
    [7, "confirmed", undefined, BEN],
    [6, "checked-off", undefined, ANN],
    [5, "wrong", "Skim", BEN],
    [4, "checked-off", undefined, ANN],
    [3, "not-found", "Shop", BEN],
    [2, "edited", undefined, ANN],
    [1, "added", undefined, BEN],
  ]);
  expect(changes[5]!.fields.map((each) => [each.field, each.before, each.after])).toEqual([
    ["quantity", "1", "2"],
    ["stores", undefined, "Shop"],
  ]);
  expect((await run(KitchenManagerList.use((m) => Effect.flip(m.history(2)))))._tag).toBe(
    "ItemNotFound",
  );
});

// Stores -----------------------------------------------------------------------------------------

test("only managers change the stores (FR-14)", async () => {
  const refused = await run(KitchenManagerStores.use((m) => Effect.flip(m.add(BEN, "Shop"))));
  expect(refused).toMatchObject({ _tag: "StoreRejected", reason: "forbidden" });
  const blank = await run(KitchenManagerStores.use((m) => Effect.flip(m.rename(ANN, 9, " "))));
  expect(blank).toMatchObject({ reason: "invalid" });
});

// Recipes ----------------------------------------------------------------------------------------

const recipeDraft = (
  name: string,
  more: Partial<ConstructorParameters<typeof RecipeDraft>[0]> = {},
  ingredients: Array<IngredientDraft> = [],
) =>
  new RecipeDraft({
    name,
    photos: [],
    sections: [new RecipeSectionDraft({ ingredients, steps: [] })],
    ...more,
  });

test("a recipe needs a name, and its link must be a web address (FR-25)", async () => {
  const blank = await run(
    KitchenManagerRecipes.use((m) => Effect.flip(m.add(BEN, recipeDraft(" ")))),
  );
  expect(blank).toMatchObject({ reason: "invalid" });
  const link = await run(
    KitchenManagerRecipes.use((m) =>
      Effect.flip(m.add(BEN, recipeDraft("Tacos", { url: "javascript:alert(1)" }))),
    ),
  );
  expect(link).toMatchObject({ reason: "invalid" });
  const taken = await run(
    KitchenManagerRecipes.use((m) => Effect.flip(m.add(BEN, recipeDraft("Taken")))),
  );
  expect(taken).toMatchObject({ reason: "duplicate" });
  const found = await run(KitchenManagerRecipes.use((m) => m.find(" recipe ")));
  expect(found[0]).toMatchObject({ up: 2, down: 1, filledIn: true });
});

test("an ingredient's quantity is a number above 0, in one of the household's units (FR-26)", async () => {
  const withIngredient = (ingredient: IngredientDraft) =>
    run(
      KitchenManagerRecipes.use((m) =>
        Effect.flip(m.add(BEN, recipeDraft("Tacos", {}, [ingredient]))),
      ),
    );
  expect(await withIngredient(new IngredientDraft({ name: "Rice", quantity: 0 }))).toMatchObject({
    reason: "invalid",
    message: "The quantity of Rice must be a number above 0.",
  });
  expect(await withIngredient(new IngredientDraft({ name: "Rice", unitId: 9 }))).toMatchObject({
    reason: "invalid",
    message: "The unit of Rice no longer exists.",
  });
  const added = await run(
    KitchenManagerRecipes.use((m) =>
      m.add(
        BEN,
        recipeDraft("Tacos", {}, [new IngredientDraft({ name: "Rice", quantity: 1.5, unitId: 3 })]),
      ),
    ),
  );
  expect(added.id).toBe(2);
});

test("anyone sees the units; only managers add one, under a new name (FR-42)", async () => {
  const calls: Array<string> = [];
  const units = await run(KitchenManagerRecipes.use((m) => m.units()));
  expect(units.map((unit) => unit.name)).toEqual(["cup"]);
  const member = await run(
    KitchenManagerRecipes.use((m) => Effect.flip(m.addUnit(BEN, "handful"))),
    { calls },
  );
  expect(member).toMatchObject({ reason: "forbidden" });
  const blank = await run(KitchenManagerRecipes.use((m) => Effect.flip(m.addUnit(ANN, " "))));
  expect(blank).toMatchObject({ reason: "invalid" });
  const taken = await run(
    KitchenManagerRecipes.use((m) => Effect.flip(m.addUnit(ANN, " cup "))),
    { calls },
  );
  expect(taken).toMatchObject({
    reason: "duplicate",
    message: "There is already a unit called cup.",
  });
  const handful = await run(
    KitchenManagerRecipes.use((m) => m.addUnit(ANN, "handful")),
    { calls },
  );
  expect(handful).toMatchObject({ id: 4, name: "handful" });
  expect(calls).toEqual(["addUnit cup", "addUnit handful"]);
});

test("members change only their own recipes; managers any (FR-27)", async () => {
  const calls: Array<string> = [];
  await run(
    KitchenManagerRecipes.use((m) => m.update(BEN, 1, recipeDraft("Tacos"))),
    { calls },
  );
  await run(
    KitchenManagerRecipes.use((m) => m.remove(ANN, 1)),
    { calls },
  );
  const missing = await run(
    KitchenManagerRecipes.use((m) => Effect.flip(m.remove(ANN, 9))),
    { calls },
  );
  expect(missing._tag).toBe("RecipeNotFound");
  expect(calls).toEqual(["update 1", "remove 1"]);
});

// The plan ---------------------------------------------------------------------------------------

const meal = (day: string, dishes = [new DishDraft({ words: "Pizza" })]) =>
  new MealDraft({ day, dishes });

test("only managers plan, for this week or later, with something to eat (FR-32–34)", async () => {
  const calls: Array<string> = [];
  const member = await run(
    KitchenManagerPlan.use((m) => Effect.flip(m.add(BEN, meal("2030-01-07")))),
    { calls },
  );
  expect(member).toMatchObject({ _tag: "MealRejected", reason: "forbidden" });
  const past = await run(
    KitchenManagerPlan.use((m) => Effect.flip(m.add(ANN, meal("2020-01-06")))),
    { calls },
  );
  expect(past).toMatchObject({
    reason: "invalid",
    message: "Only this week and later can be planned.",
  });
  const empty = await run(
    KitchenManagerPlan.use((m) =>
      Effect.flip(m.add(ANN, meal("2030-01-07", [new DishDraft({ words: " " })]))),
    ),
    { calls },
  );
  expect(empty).toMatchObject({ reason: "invalid" });
  const notADay = await run(
    KitchenManagerPlan.use((m) => Effect.flip(m.add(ANN, meal("2030-02-30")))),
    { calls },
  );
  expect(notADay).toMatchObject({ reason: "invalid" });
  await run(
    KitchenManagerPlan.use((m) => m.add(ANN, meal("2030-01-07"))),
    { calls },
  );
  const moved = await run(
    KitchenManagerPlan.use((m) => Effect.flip(m.update(ANN, 99, meal("2030-01-08")))),
    { calls },
  );
  expect(moved._tag).toBe("MealNotFound");
  expect(calls).toEqual(["add 2030-01-07"]);
});

test("suggestions: anyone suggests, only its maker withdraws, managers accept or dismiss (FR-37, 38)", async () => {
  const calls: Array<string> = [];
  const made = await run(
    KitchenManagerPlan.use((m) =>
      m.suggest(ANN, new SuggestionDraft({ dish: new DishDraft({ words: "Pizza" }) })),
    ),
    { calls },
  );
  expect(made.suggestedBy).toBe(ANN);
  const nothing = await run(
    KitchenManagerPlan.use((m) =>
      Effect.flip(m.suggest(BEN, new SuggestionDraft({ dish: new DishDraft({}) }))),
    ),
    { calls },
  );
  expect(nothing).toMatchObject({ reason: "invalid" });
  const notTheirs = await run(
    KitchenManagerPlan.use((m) => Effect.flip(m.withdraw(ANN, 7))),
    { calls },
  );
  expect(notTheirs).toMatchObject({ reason: "forbidden" });
  await run(
    KitchenManagerPlan.use((m) => m.withdraw(BEN, 7)),
    { calls },
  );
  const memberDismiss = await run(
    KitchenManagerPlan.use((m) => Effect.flip(m.dismiss(BEN, 7))),
    { calls },
  );
  expect(memberDismiss).toMatchObject({ reason: "forbidden" });
  const accepted = await run(
    KitchenManagerPlan.use((m) => m.accept(ANN, 7, meal("2030-01-07"))),
    { calls },
  );
  expect(accepted.id).toBe(6);
  const gone = await run(
    KitchenManagerPlan.use((m) => Effect.flip(m.accept(ANN, 8, meal("2030-01-07")))),
    { calls },
  );
  expect(gone._tag).toBe("SuggestionNotFound");
  expect(calls).toEqual(["close 7"]);
});

test("the plan reads at most about three months at once", async () => {
  expect(await run(KitchenManagerPlan.use((m) => m.meals("2026-01-01", "2026-12-31")))).toEqual([]);
  expect(await run(KitchenManagerPlan.use((m) => m.meals("2026-12-07", "2026-12-01")))).toEqual([]);
});
