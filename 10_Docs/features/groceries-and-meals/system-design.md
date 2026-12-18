# Groceries and meals: system design

One new kitchen area holds the whole feature. A `kitchen-manager` module carries the use cases, and a `kitchen-access` module owns a new `kitchen` schema in Postgres. A new generic `storage-utility` keeps photos in S3-compatible object storage. Nothing existing changes, except that startup also migrates the kitchen schema and creates the bucket, and the web app calls the new manager (the calendar page included, for planned meals).

Requirements: [functional-requirements.md](functional-requirements.md). Structure: `groceries-and-meals.design.json`, deleted once built; it is in git at commit db82d3e, and `just map` shows the system as built.

## Services

| Service                    | New or changed | What it encapsulates                                                                                                       |
| -------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `kitchen-manager/list`     | New            | The grocery list's use cases: adding, suggested items, shopping, checking at home, an item's history, photos               |
| `kitchen-manager/stores`   | New            | Managing the stores (managers only)                                                                                        |
| `kitchen-manager/recipes`  | New            | The recipe collection, its reviews and the units ingredients are measured in                                               |
| `kitchen-manager/plan`     | New            | The weekly meal plan and members' meal suggestions                                                                         |
| `kitchen-access/groceries` | New            | Items and their versions, products, stores and photos; migrates the `kitchen` schema; the 24-hour and duplicate-name rules |
| `kitchen-access/recipes`   | New            | Recipes, their sections, steps, ingredients, photos and reviews; the units                                                 |
| `kitchen-access/meals`     | New            | Planned meals, upcoming ingredients, waiting suggestions                                                                   |
| `storage-utility`          | New            | A bucket of objects by key over the S3 API (`migrate`, `put`, `get`); implementation `skippy-storage-utility-s3`           |
| `startup-manager`          | Changed        | Also migrates the kitchen schema and creates the bucket                                                                    |

Managers check roles and ownership (FR-5, 27, 32, 35, 37) by reading the actor from `user-access/members#get`. The kitchen accesses reach Postgres through `database-utility`, taken when their layers are built; the design format can't show that, so it is in their notes.

## Main flows

1. **Suggested items (FR-8–13, 36):** `list#suggest` → `groceries#staples` (the 10 most-bought products in 3 months) → `meals#upcoming` (meals from today, with their recipes' ingredients by product) → `groceries#list`. The manager groups ingredients by product with each need, and marks those already on the list.
2. **Shopping and checking at home (FR-16–24):** `list#checkOff` → `groceries#checkOff` appends an in-cart version (a no-op if already in the cart). At home, `list#confirm` or `list#markWrong` appends a bought or a to-get version. An in-cart item 24 hours past `checked_at` reads as bought.
3. **An item's history (FR-41):** `list#history` → `groceries#history` returns every version; the manager names each change by comparing consecutive versions.
4. **Accepting a meal suggestion (FR-38):** `plan#accept` → `user-access/members#get` (manager?) → `meals#accept`, which adds the meal and deletes the suggestion in one transaction.

## Data

All new, in the `kitchen` schema; no existing data changes.

- `products`: each thing that can be bought, named once, with a normalized `name_key` (case and plurals ignored).
- `stores`: the stores.
- `item_states`: lookup, `to_get`, `in_cart`, `bought`.
- `photos`: each uploaded photo once: its key in the bucket and content type. Never deleted.
- `grocery_items`: every version of every item, append-only like `calendar.calendar_events` (`root_item_id`, `version`, `previous_id`, `deleted`): product, quantity, note, photo, state, `checked_at`, couldn't-find date and store, wrong reason. The list is the latest live versions; bought items stay as the purchase history.
- `item_stores`: each version's store tags.
- `dishes`: each thing eaten at a meal, with or without a recipe, named once.
- `recipes`: a dish's recipe (one per dish), with `url` and `citation`, shaped on schema.org `Recipe`.
- `recipe_photos`: photos of the recipe, such as cookbook pages, in order.
- `units`: the units an ingredient is measured in, such as cup or tbsp; seeded with the common ones, and managers add more.
- `recipe_ingredients`: product, quantity (a number) and unit, in order within their section.
- `recipe_sections` and `recipe_steps`: schema.org `HowToSection` and `HowToStep`, in order; a section is a part of the recipe with its own ingredients and steps, and there is one unnamed section when the recipe isn't grouped.
- `thumbs`: lookup, `up`, `down`.
- `recipe_reviews`: one per member per recipe: thumb and comment.
- `meals`: a day and a name (none for the day's dinner).
- `meal_dishes`: a meal's dishes, in order.
- `meal_suggestions`: waiting suggestions only: dish, day, note.

## Requirements

| Requirements  | Provided by                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-1–5        | `list#list`, `list#add` (duplicate by product, FR-4), `list#update`, `list#remove`                                                               |
| FR-6, 7       | Nothing changes the list but these operations; the empty state is the page's                                                                     |
| FR-8–13       | `list#suggest`, `list#addStaple` (reuses the photo)                                                                                              |
| FR-14         | `stores#list`, `add`, `rename`, `remove`                                                                                                         |
| FR-15, 16     | `list#list` with store tags; the page orders by the chosen store. One item, many tags                                                            |
| FR-17, 18, 21 | `list#checkOff`, `uncheck`, `markNotFound`, `clearNotFound`; versions with a unique `previous_id`                                                |
| FR-19         | The list page polls every few seconds and marks items added by others since it opened (by `created_at`). Must appear within about 5 seconds      |
| FR-20         | The page shows a change as done only when its call succeeds                                                                                      |
| FR-22–24      | `list#confirm`, `list#markWrong`; the 24-hour rule when reading                                                                                  |
| FR-25–31, 43  | `recipes#find`, `get` (with upcoming uses, for the warning), `add`, `update`, `remove`, `review`, `removeReview`; `list#photo` for recipe photos |
| FR-32–36      | `plan#meals`, `add`, `update`, `remove`; FR-36 is a link from the plan to the list's suggestions                                                 |
| FR-37, 38     | `plan#suggest`, `withdraw`, `suggestions`, `accept`, `dismiss`                                                                                   |
| FR-39         | The calendar page also calls `plan#meals`; meals are read-only there                                                                             |
| FR-42         | `recipes#units`, `recipes#addUnit` (managers only)                                                                                               |
| FR-40         | Members are only ever marked removed, so `created_by` keeps their name                                                                           |
| FR-41         | `list#history`                                                                                                                                   |

## What you need to provide

- Garage in the k8s cluster, when deployed: an S3 endpoint, access key, secret and bucket name, passed to the apps as Aspire parameters.
- Locally, nothing: Aspire runs an S3-compatible container (Garage preferred, to match production).

## Decisions

- 2026-12-17: One kitchen area: a `kitchen-manager` module (list, stores, recipes, plan) over a `kitchen-access` module (groceries, recipes, meals) in one `kitchen` schema. Suggested items read the list's history and the plan's recipes inside one manager, so no area calls across another. Two separate grocery and meal areas would double the packages and still couple through suggestions.
- 2026-12-17: Auto-bought after 24 hours (FR-24) is applied when reading: an item in the cart for over 24 hours counts as bought. No timer job.
- 2026-12-17: Live updates (FR-19) come from the list page polling; items carry `created_at`, so the page can mark others' new items. No push channel.
- 2026-12-17: The calendar page reads the planned meals from `kitchen-manager/plan` itself; `calendar-manager` doesn't learn about meals (FR-39).
- 2026-12-17: Photos go to S3-compatible object storage: Garage in the k8s cluster, and an S3 container run by Aspire locally. A new generic `storage-utility` (put and get bytes by key) with an S3 implementation holds the third-party client. `kitchen-access` calls it and records each photo in its own tables, so one access owns "an item and its photo". A `photo-access` was rejected because the manager would have to keep the photo and the item in step across two accesses.
- 2026-12-17: Recipes are shaped on schema.org `Recipe`, the only widely used recipe structure (Open Recipe Format, RecipeML and Cooklang are niche or abandoned): steps are their own table, `recipe_steps`, an ordered list of `HowToStep` text; the author is `created_by`.
- 2026-12-17: Names are normalized into tables of their own. `products` names each thing that can be bought, once; grocery items and recipe ingredients point to it, so staples, grouping of ingredients and duplicate checks work by product. `dishes` names each thing eaten at a meal, with or without a recipe; a recipe belongs to one dish, and meals and meal suggestions point to dishes, so removing a recipe leaves the dish and its name (FR-31). Free-text `words` columns were dropped.
- 2026-12-17: Recipe steps are grouped as schema.org does: `recipe_sections` (`HowToSection`, an optional name) hold ordered `recipe_steps` (`HowToStep`). A recipe without groups has one unnamed section. Sections are one level deep; schema.org's nesting isn't kept.
- 2026-12-17: Photos are a `photos` table, one row per uploaded file, which grocery items and recipes point to. Re-adding a staple reuses its photo rather than copying the file, so `storage-utility` has no copy. Photos are never deleted, since item history keeps pointing to them.
- 2026-12-17: Grocery items are versioned like `calendar.calendar_events`: append-only, each change (add, edit, check off, couldn't find, wrong, confirm, remove) a new version linked by `previous_id` and `root_item_id`, with store tags per version in `item_stores`. This gives who did what and when, keeps every "wrong one" reason, and the unique `previous_id` stops two simultaneous changes from both landing (FR-21).
- 2026-12-17: A recipe's source can be a web link (`url`), photos of the recipe such as cookbook pages (`recipe_photos`), or a note (`citation`), following schema.org. Only the name is required, so a recipe can start as a name with a link or photos and be filled in later. FR-25 and the scope were changed to say so; photos of the finished dish stay out of scope.
- 2026-12-17: An item's history is shown (new FR-41): `kitchen-manager/list#history` reads every version through `kitchen-access/groceries#history`. Each change is named by comparing consecutive versions, as the calendar does, rather than by storing a change type.
- 2026-12-17: Fixed sets of values are lookup tables, never text enums, so the data can't drift; a lookup has a seeded `smallint` key and a unique `code`, and other columns only when something uses them. The data guideline was rewritten to say so; earlier features keep their enums. Here: `kitchen.item_states` (to get, in the cart, bought) and `kitchen.thumbs` (up, down). Couldn't find, wrong one and removed stay marks on the item, not states.
- 2026-12-17: Recipes are named by their dish, and a dish has at most one recipe, so two recipes can't share a name.
- 2026-12-17 (build): Removing a store deletes its tags from every version of every item and clears the "couldn't find" marks that name it, without appending versions: the store and the rows that point to it go together, so the keys hold. An item's history then no longer shows that store.
- 2026-12-17 (build): `kitchen-manager/list#markWrong` also fails with `ItemRejected` when no reason is given, since FR-23 asks why.
- 2026-12-17 (build): `kitchen-access/recipes#add` and `#update` also fail with `DuplicateName` when the dish already has a recipe, following "a dish has at most one recipe". Renaming a recipe renames its dish, or moves the recipe to an existing dish of that name that has none.
- 2026-12-17 (build): No operation reads `item_states` or `thumbs`: their seeded keys are constants in the access. Each change reads the item or recipe back whole, so the call lists name the tables that read touches.
- 2026-12-17 (build): The web app gets the stores with the list (`list#list` returns both), so it doesn't call `stores#list`.
- 2026-12-17 (build): Locally, the S3 container Aspire runs is Garage too, as in the cluster: one node, keys made fresh each run, data in a volume. The bucket is made by a startup step through `storage-utility#migrate`. Photos are served to signed-in members at `/photos/<id>`.
- 2026-12-17 (build): Ingredients get units (FR-26 changed, FR-42 added, at the user's request): a quantity is a number, and a unit is chosen from `kitchen.units`, which managers add to. Units aren't a lookup, since the household adds rows; the migration seeds the common ones. Quantities already stored keep their leading number. Units can't be renamed or removed yet. Grocery suggestions show the need as words, such as "2 cup for Soup (Thu)".
- 2026-12-17 (build): Ingredients are grouped into the same parts as the steps (new FR-43, at the user's request): `recipe_ingredients` gains `section`, keyed and tied to `recipe_sections` like `recipe_steps`. A recipe is a list of parts, each with its ingredients and steps, rather than an ingredient list beside grouped steps. Ingredients stored before go into each recipe's first part. schema.org keeps `recipeIngredient` flat, so an export would list them in order.

## Open questions

- None.
