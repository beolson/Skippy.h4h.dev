# Groceries and meals

## Overview

Things the household needs often never reach the person shopping, and the shopper sometimes comes home with the wrong thing. This feature gives the household one shared grocery list that anyone can add to from anywhere, use in the store and check at home. It also adds a weekly meal plan and a recipe collection, so the week's meals and the list can be worked out in one sitting.

## People

- **Member:** anyone who can sign in to Skippy. Adds to the grocery list, shops from it, checks purchases at home, adds and reviews recipes, suggests meals, and sees the meal plan.
- **Manager:** a member who can also make the meal plan, handle meal suggestions, manage the stores, and change or remove anyone's grocery items and recipes.

## Scope

**In scope**

- One shared grocery list with store tags, quantities, notes and photos
- Suggestions while making the list: staples and ingredients of upcoming meals
- Checking off in the store, and checking purchases at home
- Recipes with thumbs up or down and comments
- A weekly meal plan, and meal suggestions from members
- Planned meals shown on the shared calendar

**Out of scope**

- Filling in a recipe from a web link
- Tracking what is at home
- Ordering from a store online
- Shopping without a connection
- Servings and scaling quantities; photos of the finished dish, tags and cooking time
- Adding up ingredient quantities, and converting between units
- Grouping the list by store section; prices and budgets
- Notifications outside the app

## Terms

- **Item:** one thing on the grocery list.
- **Store tag:** marks an item as meant for a particular store. An item can have none, one or several.
- **To get / in the cart / bought:** an item's three states. It is _to get_ until checked off, _in the cart_ until checked at home, then _bought_.
- **Staple:** one of the 10 items bought most often in the last 3 months.
- **Upcoming meal:** a planned meal for today or later.
- **Suggested item:** something Skippy offers while the list is being made. It isn't on the list until someone adds it.
- **Meal suggestion:** a member's idea for a meal, waiting for a manager.

## Functional requirements

### Adding to the grocery list

- **FR-1:** The household has one grocery list. Every member sees the same list, and any member can add an item at any time.
- **FR-2:** An item needs only a name. It can also have a quantity in free wording, a note, a photo and store tags.
- **FR-3:** Each item shows who added it.
- **FR-4:** Adding an item whose name is already on the list (ignoring upper and lower case, and singular or plural) shows the existing one. The member can leave it, add a second one with its own details, or change the existing one if FR-5 allows.
- **FR-5:** Members can edit and remove only items they added. Managers can edit and remove any item.
- **FR-6:** Nothing is added to or removed from the list because the meal plan changed. Only a person adds or removes items.
- **FR-7:** An empty list says so and offers to add items.

### Suggested items

- **FR-8:** A member making the list can ask for suggested items: the staples, and the ingredients of upcoming meals' recipes. Each is added only when the member chooses it.
- **FR-9:** Choosing a staple adds it in one step, with the quantity, note, photo and store tags it had when last bought.
- **FR-10:** Purchases marked wrong don't count towards staples. If fewer than 10 different items were bought in the last 3 months, all of them are shown.
- **FR-11:** An ingredient needed by several upcoming meals is offered once, showing each need, with its meal's day and date, such as "Onions: 1 for Tacos (Tue, Dec 3), 2 for Soup (Thu, Dec 5)". The member can set the quantity when adding it.
- **FR-12:** A suggested item already on the list says so.
- **FR-13:** Suggestions start fresh each time. Skippy doesn't remember which were skipped or already bought.

### Stores

- **FR-14:** Managers can add, rename and remove stores. Removing a store takes its tag off items; the items stay.
- **FR-15:** Choosing a store shows the whole list, with items tagged for that store first. The other items show their store tags.
- **FR-16:** An item tagged for several stores is one need: checking it off at any store checks it off everywhere.

### In the store

- **FR-17:** Any member can check off an item, which moves it to _in the cart_, and can undo that.
- **FR-18:** Any member can mark an item "couldn't find". It stays on the list, showing the date and the chosen store, until it is checked off or the mark is cleared.
- **FR-19:** A change by one member appears for others viewing the list within about 5 seconds, without refreshing. Items added by others since a member opened the list are marked as new.
- **FR-20:** If a change can't be saved, such as when the connection is lost, the member is told, and the list doesn't show it as done.
- **FR-21:** If two members check off the same item, it is checked off once, with no error.

### Checking at home

- **FR-22:** Items in the cart are shown under "Check these", with their quantity, note and photo. Any member can confirm them as right, one by one or all at once, which makes them _bought_.
- **FR-23:** Any member can mark an item in the cart as wrong and say why. It returns to _to get_, flagged "wrong one last time" with the reason, which the next shopper sees.
- **FR-24:** An item neither confirmed nor marked wrong within 24 hours of being checked off counts as _bought_.
- **FR-41:** Any member can see an item's history: each change, such as when it was added, edited, checked off, marked couldn't find or wrong, and confirmed, with who made it and when.

### Recipes

- **FR-25:** Any member can add a recipe with a name, ingredients, steps, and where to find it: a web link, photos (such as a cookbook page), or a note such as "Joy of Cooking, p. 212". Only the name is required, so a recipe can start as just a name and a link or photo, and be filled in later.
- **FR-26:** An ingredient has a name, an optional quantity as a number (such as 1.5), and an optional unit chosen from the household's units, such as cups or tbsp.
- **FR-42:** The household's units start with the common ones. Managers can add more.
- **FR-43:** A recipe's ingredients and steps can be grouped into named parts, such as "For the sauce", each with its own ingredients and steps.
- **FR-27:** Members can edit and remove recipes they added. Managers can edit and remove any.
- **FR-28:** Each member can give a recipe one thumbs up or down with an optional comment, and change or remove it later. Reviews belong to the recipe, not to a particular meal.
- **FR-29:** A recipe shows its number of thumbs up and down, and each person's review.
- **FR-30:** Members can find recipes by name.
- **FR-31:** Removing a recipe used in upcoming meals warns first. Planned meals keep its name as plain words.

### Meal plan

- **FR-32:** The plan covers weeks from Monday to Sunday. Every member can see it; only managers can change it. Any current or future week can be planned.
- **FR-33:** Each day has a place for dinner. Managers can add other named meals to a day, such as "Birthday brunch".
- **FR-34:** A meal is one or more recipes, plain words such as "Leftovers", or both.
- **FR-35:** Managers can change, move or remove planned meals. Days with nothing planned show as such.
- **FR-36:** A manager can go straight from planning the week to making the grocery list with suggested items.

### Meal suggestions

- **FR-37:** Any member can suggest a meal, as a recipe or plain words, with an optional day and note. Members can withdraw their own.
- **FR-38:** Managers see all waiting suggestions, with who made them, while planning. They can put one on the plan or dismiss it; either way it stops waiting. Suggestions otherwise wait indefinitely.

### Calendar and household

- **FR-39:** The shared calendar shows each day's planned meals, set apart from events. Selecting one opens the meal plan. Meals can't be changed from the calendar, and the calendar's events are unaffected.
- **FR-40:** When a member is removed from the household, what they added stays and still shows their name.

## Constraints

- Uses Skippy's existing sign-in, members and managers.
- Must be usable on a phone in a store. A connection is required.

## Open questions

- None.
