# Groceries and meals

The household has one shared grocery list that any member can add to from anywhere, shop from in a
store and check at home. Beside it are a recipe collection and a weekly meal plan, so the week's
meals and the list can be worked out in one sitting; planned meals also show on the shared calendar.

Sign-in, members and managers come from [sign-in.md](../sign-in/README.md); the calendar is
[calendar.md](../calendar/README.md).

The code and tests cite the [requirements](functional-requirements.md) by number, such as "(FR-24)".
The [system design](system-design.md) has the decisions, and [verification](verification.md) what was
checked.

## What members can do

A **manager** is a member with the manager role ([sign-in.md](../sign-in/README.md)). The header links to
**Groceries**, **Meals** and **Recipes**.

**Grocery list** (`/groceries`, [routes/groceries.tsx](../../../20_Apps/skippy-web/src/routes/groceries.tsx))

- **Add an item**: a name, and optionally a quantity in words ("2 cartons"), a note, store tags and a
  photo (an image, at most 10 MB) ([item-form.tsx](../../../20_Apps/skippy-web/src/components/kitchen/item-form.tsx)).
  After adding, the form empties, store ticks included.
- **Already on the list**: a name that matches an item to get or in the cart, ignoring case and a
  plural last word ("tomato" = "Tomatoes"), shows that item and who added it, with **Leave it**,
  **Add a second one** and, if the member may change it, **Change it**.
- Each item shows its quantity, note, photo, store tags, "Added by …", and **New** if someone else
  added it since the page was opened. The page reads the list every 3 seconds while it is visible.
- **Edit** and **Remove** appear on the member's own items, and on every item for a manager.
- **History**: each change, who made it and when; an edit lists the fields it changed, before and
  after ([item-history.tsx](../../../20_Apps/skippy-web/src/components/kitchen/item-history.tsx)).
- **Shopping at**: choosing a store puts the items tagged for it first; the others show their tags.
  "Any store" keeps the order they were added in.
- **To get**: **Got it** checks an item off into the cart, for every store. **Couldn't find** marks
  it with the date and the chosen store (none for "Any store") until it is checked off or
  **Clear couldn't find** is pressed. An item last marked wrong shows "Wrong one last time: …".
- **Check these**: items in the cart, with quantity, note and photo. **Right** or **All right**
  makes them bought; **Wrong** asks what was wrong and puts the item back to get; **Undo** takes it
  out of the cart.
- An item in the cart for 24 hours counts as bought and leaves the list.
- **Suggest items** opens the suggestions
  ([suggested-items.tsx](../../../20_Apps/skippy-web/src/components/kitchen/suggested-items.tsx)),
  worked out afresh each time:
  - **For the meals coming up**: each ingredient of the recipes of meals planned from today, once,
    with each need, such as "1.5 cup for Lasagne (Mon, Mar 20)". A quantity can be typed before
    adding it.
  - **Bought most often**: the 10 items bought most in the last 3 months (all of them, if fewer).
    Adding one copies its quantity, note, photo and store tags as last bought.
  - Either shows **On the list** when the item is already there. Nothing is added until chosen.
- An empty list says so and links to the suggestions. A failed change says "That wasn't saved.
  Check your connection and try again." and the list doesn't show it as done.
- **Stores** (managers only): add, rename and remove. Removing a store takes its tag off every item;
  the items stay.

**Recipes** (`/recipes`, [routes/recipes/index.tsx](../../../20_Apps/skippy-web/src/routes/recipes/index.tsx); `/recipes/<id>`, [$recipeId.tsx](../../../20_Apps/skippy-web/src/routes/recipes/$recipeId.tsx))

- **Find by name**, with thumbs up and down counts, and "Not filled in" on recipes that have no
  ingredients or steps yet.
- **New recipe** ([recipe-editor.tsx](../../../20_Apps/skippy-web/src/components/kitchen/recipe-editor.tsx)):
  only the name is required. Where to find it: a web link, a note ("Joy of Cooking, p. 212") and
  photos, such as cookbook pages. Ingredients have a name, an optional number and an optional unit
  from the household's units. **Add a part** groups ingredients and steps into named parts, such as
  "For the sauce". Steps are one per line.
- Members edit and remove their own recipes; managers any. Removing one lists the planned meals from
  today that use it first; those meals keep its name.
- **Reviews**: each member gives one thumbs up or down with an optional comment, and can change or
  remove it. The recipe shows the counts and each review.
- **Units** (managers only add): the list starts with the common units; a name already there is
  refused.

**Meal plan** (`/plan`, [routes/plan.tsx](../../../20_Apps/skippy-web/src/routes/plan.tsx))

- A week from Monday to Sunday, with **← Week**, **This week** and **Week →**. Each day shows its
  meals, or "Nothing planned".
- Managers plan this week and later: **Add a meal** on a day, with a name ("Birthday brunch"; empty
  means dinner) and one or more dishes, each a recipe or plain words such as "Leftovers"
  ([meal-form.tsx](../../../20_Apps/skippy-web/src/components/kitchen/meal-form.tsx)). They change,
  move to another day, and remove meals. Members see the plan, without these buttons.
- **Make the grocery list** (managers) opens the grocery list with the suggestions open.
- **Suggest a meal**: any member, as a recipe or words, with an optional day and note. Members see
  and can withdraw their own; managers see every waiting suggestion, who made it, and can put it on
  the plan (opening the meal form with it filled in) or dismiss it.

**Calendar** (`/`, [routes/index.tsx](../../../20_Apps/skippy-web/src/routes/index.tsx))

- Each day shows its planned meals, dashed, as "🍽 Dinner: Curry, Salad". Clicking one opens the plan
  for that week. Meals can't be changed there.

## How it works

### Services

Every operation, and each one's call chain, is in `just map`.

| Service        | Kind                  | Package                                                                                                                                | What it does                                                                                                                                                                                      |
| -------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| KitchenManager | Manager (web)         | [contract](../../../30_Packages/10-skippy-kitchen-manager-contract), [implementation](../../../30_Packages/10-skippy-kitchen-manager)  | `list`: the grocery list, suggestions, shopping, checking at home, history, photos. `stores`. `recipes`, their reviews and units. `plan`: the meals and meal suggestions. Checks who may do what. |
| KitchenAccess  | ResourceAccess module | [contract](../../../30_Packages/30-skippy-kitchen-access-contract), [postgres](../../../30_Packages/30-skippy-kitchen-access-postgres) | `groceries`, `recipes` and `meals`, sharing the `kitchen` schema, which `groceries.migrate()` migrates. Holds the name matching, the 24-hour rule and the items' versions.                        |
| StorageUtility | Utility               | [contract](../../../30_Packages/40-skippy-storage-utility-contract), [s3](../../../30_Packages/40-skippy-storage-utility-s3)           | A bucket of objects by key over the S3 API: `migrate` (make the bucket), `put`, `get`. Knows nothing of photos.                                                                                   |
| StartupManager | Manager (CLI)         | [10-skippy-startup-manager](../../../30_Packages/10-skippy-startup-manager)                                                            | Also makes the bucket and migrates `kitchen.*`.                                                                                                                                                   |

The managers read the actor through `user-access/members#get`: only an active member counts, and
only an active manager may do what managers do. Checking off, couldn't find, confirming and marking
wrong are open to any member.

The web app's server functions are in [server/kitchen.ts](../../../20_Apps/skippy-web/src/server/kitchen.ts).
Photos are served to signed-in members at `/photos/<id>`
([routes/photos/$photoId.ts](../../../20_Apps/skippy-web/src/routes/photos/$photoId.ts)), cached by the
browser, since a photo never changes.

### Main flows

- **Suggested items:** `list#suggest` reads the staples (`groceries#staples`), the meals from today
  with their recipes' ingredients (`meals#upcoming`) and the list, then groups the ingredients by
  product and marks what is on the list. "Today" is the browser's date.
- **Adding a staple:** `list#addStaple` → `groceries#copy` makes a new item from the bought one,
  pointing to the same photo.
- **Shopping:** `list#checkOff` appends an in-cart version with `checked_at`; checking off an item
  already in the cart changes nothing, so two members checking off together land once.
- **Accepting a meal suggestion:** `plan#accept` adds the meal and deletes the suggestion in one
  transaction.

### Item versions

`kitchen.grocery_items` is append-only, like `calendar.calendar_events`
([calendar.md](../calendar/README.md#event-versioning)): each add, edit, check off, undo, couldn't find,
wrong, confirm and remove is a new version, linked by `root_item_id` and `previous_id`, with its store
tags in `item_stores`. `previous_id` is unique, so of two changes from the same version the second is
retried (up to 3 times) from the new latest. A change that would alter nothing appends nothing.

- The list is the latest live version of each item that isn't bought. Bought items stay as the
  purchase history, which the staples are counted from.
- **Bought** is read, not written, for the 24-hour rule: a version in the cart whose `checked_at` is
  24 hours old reads as bought. Confirming writes a bought version.
- History names each change by comparing consecutive versions.

## Data

All in the `kitchen` schema ([schema.ts](../../../30_Packages/30-skippy-kitchen-access-postgres/src/schema.ts)),
which refers to `user.members` and migrates after it ([persistence.md](../../persistence.md)).

| Table                | Purpose                                                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `products`           | Each thing that can be bought, named once. Grocery items and ingredients point to it.                                                    |
| `dishes`             | Each thing eaten at a meal, with a recipe or as words, named once. Meals, suggestions and recipes point to it.                           |
| `stores`             | The stores; names unique.                                                                                                                |
| `item_states`        | Lookup: `to_get` (1), `in_cart` (2), `bought` (3).                                                                                       |
| `thumbs`             | Lookup: `up` (1), `down` (2).                                                                                                            |
| `photos`             | Each uploaded photo: its key in the bucket (`kitchen/photos/<uuid>`) and content type. Never deleted.                                    |
| `grocery_items`      | Every version of every item (see [Item versions](#item-versions)): product, quantity, note, photo, state, couldn't-find and wrong marks. |
| `item_stores`        | Each version's store tags.                                                                                                               |
| `recipes`            | A dish's recipe, at most one per dish, with `url` and `citation`.                                                                        |
| `recipe_photos`      | The recipe's photos, in order.                                                                                                           |
| `recipe_sections`    | A recipe's parts, in order; one unnamed part when it isn't grouped.                                                                      |
| `recipe_ingredients` | Product, quantity (a number) and unit, in order within their part.                                                                       |
| `recipe_steps`       | The steps' text, in order within their part.                                                                                             |
| `units`              | The units ingredients are measured in, seeded with the common ones.                                                                      |
| `recipe_reviews`     | One per member per recipe: thumb, comment, when.                                                                                         |
| `meals`              | A day, and a name (none for dinner).                                                                                                     |
| `meal_dishes`        | A meal's dishes, in order.                                                                                                               |
| `meal_suggestions`   | Waiting suggestions only: dish, day, note. Deleted when accepted, dismissed or withdrawn.                                                |

Rules the tables don't show:

- **Names are matched by key** (`name_key`): lower case, single spaces, and the last word made
  singular, so "Onions" and "onion" are one product. Only the last word: "cherry tomatoes" matches
  "cherry tomato". The first spelling is the one shown.
- **A recipe is named by its dish**, so two recipes can't share a name. Renaming a recipe renames its
  dish, so meals using it show the new name; renaming it to an existing dish without a recipe moves it
  there. Removing a recipe deletes it and its reviews, and leaves the dish, so meals keep the name.
- **Removing a store** deletes its tags from every version of every item and clears couldn't-find
  marks naming it, without new versions; an item's history then no longer shows that store.
- Meals, recipes and reviews are changed in place; only grocery items keep history.
- Every table with an identity key has audit columns (`created_at/by`, `updated_at/by`), which is how
  "Added by" survives a member's removal: members are only ever marked removed.

## Configuration and setup

- Photos need an S3-compatible bucket: the `S3_*` variables in
  [SystemSetup.md](../../../SystemSetup.md#environment-variables). Locally Aspire runs Garage and sets
  them; nothing to do.
- `skippy startup` makes the bucket and migrates `kitchen.*`.
- `just db-reset` deletes the local database and bucket, to see the app empty
  ([persistence.md](../../persistence.md)).

## Not supported

Deliberately out of scope:

- Filling in a recipe from a web link; photos of the finished dish, tags, cooking time, servings and
  scaling.
- Adding up ingredient quantities, or converting between units; suggestions list each need
  separately.
- Tracking what is at home; ordering online; prices and budgets; grouping the list by store section.
- Shopping without a connection; notifications outside the app.

Not built:

- Units can't be renamed or removed.
- No push updates: the list page polls.

## Known gaps

- The list, the duplicate check and the staples read the latest version of every item ever added,
  bought ones included, and filter in memory; the list does so every 3 seconds per open page. Fine
  for a household's volume; it will slow as the purchase history grows.
- Photos are never deleted, even when nothing points to them any more.
- Planning is allowed from the Monday of the week containing yesterday (UTC), to allow for time
  zones, so on a Monday a manager can still plan the day before.
- Couldn't find with "Any store" records no store.
- The kitchen access's Postgres tests need `DB_URI` and are skipped by `just ci` without it.

## Why it works this way

- **One kitchen area**, one manager module over one access module in one schema: suggested items
  read both the list's history and the plan's recipes, so separate grocery and meal areas would
  have coupled through suggestions while doubling the packages.
- **Products and dishes are named once**, in their own tables, so staples, grouping ingredients and
  duplicate checks work by product, and a meal keeps its dish's name when the recipe goes.
- **Grocery items are versioned like calendar events**: one table gives who did what and when,
  keeps every "wrong one" reason, and stops two simultaneous changes from both landing.
- **Bought after 24 hours is applied when reading**, so there is no timer job.
- **Live updates by polling**, with `created_at` to mark others' new items; no push channel.
- **The calendar page reads meals from `kitchen-manager/plan` itself**; CalendarManager doesn't
  know about meals.
- **Photos in S3-compatible storage** (Garage, locally and in the cluster) behind a generic
  `storage-utility`. KitchenAccess records each photo in its own tables, so one access owns "an item
  and its photo"; a separate photo access would have made the manager keep the two in step. Re-adding
  a staple reuses its photo, so photos are never copied or deleted.
- **Recipes follow schema.org `Recipe`**, the only widely used recipe structure: parts are
  `HowToSection`s, steps `HowToStep`s, one level deep. Ingredients are grouped into the same parts
  (schema.org keeps them flat, so an export would list them in order).
- **Fixed sets are lookup tables** (`item_states`, `thumbs`), per the
  [data guideline](../../System_Design_Guidelines/data.md). Couldn't find, wrong and removed are marks
  on an item, not states. Units aren't a lookup, since managers add rows.
