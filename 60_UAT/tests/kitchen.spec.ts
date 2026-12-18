import { expect, type Locator, type Page, test } from "@playwright/test";
import { clickUntil, signInAs, signInAsManager } from "./sign-in.ts";

// The dev server compiles each page's code on first use, so hydration can take a while.
test.setTimeout(240_000);

/** A 1×1 PNG: enough for the browser to draw, shrink and send as a JPEG. */
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** Opens the grocery list and waits for it to hydrate: the extra fields open only once it has. */
const openList = async (page: Page) => {
  await page.goto("/groceries");
  const form = page.getByRole("form", { name: "Add an item" });
  await clickUntil(
    () => form.getByRole("button", { name: "Add a note, photo or store" }).click(),
    form.getByLabel("Note"),
  );
  return form;
};

/** The item's row in a section of the list. */
const rowIn = (section: Locator, name: string) =>
  section.getByRole("listitem", { name, exact: true });

/** A member the manager invites, signed in in a browser of their own. */
const inviteMember = async (
  page: Page,
  browser: import("@playwright/test").Browser,
  name: string,
  email: string,
) => {
  await page.goto("/household");
  const add = page.getByRole("complementary", { name: "Add member" });
  await clickUntil(() => page.getByRole("button", { name: "Add member" }).click(), add);
  await add.getByLabel("Name").fill(name);
  await add.getByLabel("Email").fill(email);
  await add.getByRole("button", { name: "Add and invite" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
  const context = await browser.newContext();
  const memberPage = await context.newPage();
  await signInAs(memberPage, email);
  await expect(memberPage.getByTestId("current-member")).toHaveText(name, {
    timeout: 60_000,
  });
  return { context, page: memberPage };
};

/**
 * The grocery list through a shop: a manager adds a store and tagged items with a photo, a second
 * add of the same item asks first (FR-4), another member sees new items appear without reloading
 * (FR-19), checks them off at the store (FR-17), can't find one (FR-18), and back home one is
 * confirmed and one is wrong with a reason (FR-22, FR-23); the history shows each change and who made it (FR-41).
 */
test("the household shops from a shared list", async ({ page, browser }) => {
  const run = Date.now().toString(36);
  const store = `Market ${run}`;
  const milk = `Milk ${run}`;
  const bread = `Bread ${run}`;
  const eggs = `Eggs ${run}`;

  const manager = await signInAsManager(page);
  let form = await openList(page);

  // A store, then a milk tagged for it, with a quantity and a photo.
  await page.locator("summary", { hasText: "Stores" }).click();
  await page.getByLabel("New store").fill(store);
  await page.getByRole("button", { name: "Add store" }).click();
  await expect(page.getByLabel(`Name of ${store}`)).toBeVisible();
  form = await openList(page);
  await form.getByLabel("Item").fill(milk);
  await form.getByLabel("Quantity").fill("2 litres");
  await form.getByLabel(store).check();
  await form
    .getByLabel("Photo")
    .setInputFiles({ name: "milk.png", mimeType: "image/png", buffer: pixel });
  await form.getByRole("button", { name: "Add", exact: true }).click();
  const toGet = page.getByRole("region", { name: "To get" });
  const milkRow = rowIn(toGet, milk);
  // The form empties for the next item, its store ticks too.
  await expect(form.getByLabel("Item")).toHaveValue("");
  await expect(form.getByLabel(store)).not.toBeChecked();
  await expect(milkRow).toContainText("2 litres");
  await expect(milkRow).toContainText(store);
  const photo = milkRow.getByRole("img", { name: `Photo of ${milk}` });
  await expect(photo).toBeVisible();
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  // The same item again (FR-4): the list asks, and leaving it adds nothing.
  await form.getByLabel("Item").fill(milk.toLowerCase());
  await form.getByRole("button", { name: "Add", exact: true }).click();
  const asked = page.getByRole("alertdialog", { name: "Already on the list" });
  await expect(asked).toContainText(`${milk} is already on the list`);
  await asked.getByRole("button", { name: "Leave it" }).click();
  await expect(rowIn(toGet, milk)).toHaveCount(1);

  // Another member has the list open; what the manager adds shows up there on its own (FR-19).
  const shopper = await inviteMember(page, browser, `Shopper ${run}`, `shopper-${run}@skippy.test`);
  await openList(shopper.page);
  await shopper.page.getByLabel("Shopping at").selectOption({ label: store });
  form = await openList(page);
  await form.getByLabel("Item").fill(bread);
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(rowIn(toGet, bread)).toBeVisible();
  await form.getByLabel("Item").fill(eggs);
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(rowIn(toGet, eggs)).toBeVisible();
  const shopperToGet = shopper.page.getByRole("region", { name: "To get" });
  await expect(rowIn(shopperToGet, eggs)).toContainText("New", {
    timeout: 15_000,
  });
  await expect(rowIn(shopperToGet, bread)).toContainText(`Added by ${manager}`);

  // At the store: milk and bread go in the cart, the eggs can't be found there (FR-17, FR-18).
  await rowIn(shopperToGet, milk)
    .getByRole("button", { name: `Check off ${milk}` })
    .click();
  await rowIn(shopperToGet, bread)
    .getByRole("button", { name: `Check off ${bread}` })
    .click();
  await rowIn(shopperToGet, eggs).getByRole("button", { name: "Couldn't find" }).click();
  await expect(rowIn(shopperToGet, eggs)).toContainText(`Couldn't find at ${store}`);
  const check = shopper.page.getByRole("region", { name: "Check these" });
  await expect(rowIn(check, milk)).toBeVisible();

  // Home: milk was right; the bread was the wrong one and goes back on the list with why.
  await rowIn(check, milk)
    .getByRole("button", { name: `${milk} is right` })
    .click();
  await expect(rowIn(check, milk)).toHaveCount(0);
  await rowIn(check, bread)
    .getByRole("button", { name: `${bread} is wrong` })
    .click();
  await check.getByLabel(`What was wrong with ${bread}`).fill("Wanted wholemeal");
  await check.getByRole("button", { name: "Mark wrong" }).click();
  await expect(rowIn(shopperToGet, bread)).toContainText("Wrong one last time: Wanted wholemeal");

  // The bread's history: added by the manager, checked off and marked wrong by the shopper (FR-41).
  await rowIn(shopperToGet, bread).getByRole("button", { name: "History" }).click();
  const history = shopper.page.getByRole("complementary", {
    name: `History of ${bread}`,
  });
  await expect(history).toContainText(`${manager} added it`);
  await expect(history).toContainText(`Shopper ${run} checked it off`);
  await expect(history).toContainText(`Shopper ${run} marked it the wrong one: Wanted wholemeal`);

  // A member can't change an item someone else added (FR-5).
  await expect(rowIn(shopperToGet, eggs).getByRole("button", { name: "Edit" })).toHaveCount(0);
  await shopper.context.close();
});

/**
 * Recipes and the plan: a manager adds a unit (FR-42) and a recipe with ingredients measured in
 * units (FR-26), a member reviews it, a member's
 * suggestion goes on the plan, the meals show on the calendar (FR-39), the grocery list suggests
 * the planned recipe's ingredients with what each is for (FR-11), and removing the recipe warns
 * about the planned meal that uses it (FR-31).
 */
test("recipes, the meal plan and its groceries", async ({ page, browser }) => {
  const run = Date.now().toString(36);
  const recipe = `Lasagne ${run}`;
  const onion = `Onion ${run}`;
  const pasta = `Pasta sheets ${run}`;
  const takeaway = `Takeaway ${run}`;
  const basil = `Basil ${run}`;
  const sprig = `sprig ${run}`;
  const tomatoes = `Tomatoes ${run}`;

  await signInAsManager(page);
  await page.goto("/recipes");
  const units = page.locator("details").filter({ hasText: "Units" });
  await units.getByText("Units", { exact: true }).click();
  await expect(units.getByLabel("Units")).toContainText("tbsp");
  // Typing before the page hydrates is lost, so type until "Add" can be pressed.
  await expect(async () => {
    await units.getByLabel("New unit").fill("");
    await units.getByLabel("New unit").fill(sprig);
    await expect(units.getByRole("button", { name: "Add" })).toBeEnabled({ timeout: 500 });
  }).toPass();
  await units.getByRole("button", { name: "Add" }).click();
  await expect(units.getByLabel("Units")).toContainText(sprig);
  await units.getByLabel("New unit").fill("cup");
  await units.getByRole("button", { name: "Add" }).click();
  await expect(units.getByRole("alert")).toHaveText("There is already a unit called cup.");
  await clickUntil(
    () => page.getByRole("button", { name: "New recipe" }).click(),
    page.getByRole("form", { name: "New recipe" }),
  );
  const editor = page.getByRole("form", { name: "New recipe" });
  await editor.getByLabel("Name").fill(recipe);
  await editor.getByLabel("Note").fill("Grandma's card");
  await editor.getByLabel("Ingredient 1", { exact: true }).fill(onion);
  await editor.getByLabel("Quantity of ingredient 1").fill("1.5");
  await editor.getByLabel("Unit of ingredient 1").selectOption({ label: "cup" });
  await editor.getByRole("button", { name: "Add an ingredient" }).click();
  await editor.getByLabel("Ingredient 2", { exact: true }).fill(pasta);
  await editor.getByRole("button", { name: "Add an ingredient" }).click();
  await editor.getByLabel("Ingredient 3", { exact: true }).fill(basil);
  await editor.getByLabel("Quantity of ingredient 3").fill("2");
  await editor.getByLabel("Unit of ingredient 3").selectOption({ label: sprig });
  await editor.getByLabel("Steps").fill("Layer it\nBake 40 minutes");
  // Grouped into parts, each with its own ingredients and steps.
  await editor.getByRole("button", { name: /Group into parts/ }).click();
  await editor.getByLabel("Name of part 1").fill("To assemble");
  await editor.getByLabel("Name of part 2").fill("For the sauce");
  await editor.getByLabel("Ingredient 1 of part 2", { exact: true }).fill(tomatoes);
  await editor.getByLabel("Quantity of ingredient 1 of part 2").fill("1");
  await editor.getByLabel("Unit of ingredient 1 of part 2").selectOption({ label: "can" });
  await editor.getByLabel("Steps of part 2").fill("Simmer 20 minutes");
  await editor.getByRole("button", { name: "Save recipe" }).click();
  await expect(page.getByRole("heading", { name: recipe })).toBeVisible();
  await expect(page.getByText("Bake 40 minutes")).toBeVisible();
  const sauce = page.getByRole("region", { name: "For the sauce" });
  await expect(sauce.getByRole("listitem")).toHaveText([`1 can ${tomatoes}`, "Simmer 20 minutes"]);
  await expect(page.getByRole("listitem").filter({ hasText: onion })).toHaveText(
    `1.5 cup ${onion}`,
  );
  await expect(page.getByRole("listitem").filter({ hasText: basil })).toHaveText(
    `2 ${sprig} ${basil}`,
  );

  // Found by part of its name (FR-30).
  await page.goto(`/recipes?name=${encodeURIComponent(`lasagne ${run}`)}`);
  await expect(page.getByRole("link", { name: new RegExp(recipe) })).toBeVisible();

  // A member reviews it, and suggests a meal (FR-28, FR-37).
  const member = await inviteMember(page, browser, `Cook ${run}`, `cook-${run}@skippy.test`);
  await member.page.goto("/recipes");
  await member.page.getByLabel("Find recipes by name").fill(recipe);
  await member.page.getByRole("link", { name: new RegExp(recipe) }).click();
  await clickUntil(
    () => member.page.getByRole("button", { name: "👍 Thumbs up" }).click(),
    member.page.getByRole("button", { name: "Remove my review" }),
  );
  await expect(member.page.getByLabel("1 thumbs up, 0 thumbs down")).toBeVisible();
  await member.page.goto("/plan");
  const suggest = member.page.getByRole("form", { name: "Suggest a meal" });
  await clickUntil(
    async () => {
      // A fill before hydration is lost when React takes over the field: clear it and fill again.
      await suggest.getByLabel("Suggestion: words").fill("");
      await suggest.getByLabel("Suggestion: words").fill(takeaway);
    },
    {
      isVisible: async () =>
        (await suggest.getByLabel("Suggestion: words").inputValue()) === takeaway &&
        (await suggest.getByRole("button", { name: "Suggest" }).isEnabled()),
    },
  );
  await suggest.getByRole("button", { name: "Suggest" }).click();
  await expect(member.page.getByRole("listitem", { name: takeaway })).toBeVisible();
  // Only managers change the plan (FR-32).
  await expect(member.page.getByRole("button", { name: "Add a meal" })).toHaveCount(0);
  await member.context.close();

  // The manager plans the lasagne for dinner, and puts the takeaway on as lunch, on a Monday of
  // this run's own, far ahead: the database outlives runs, and a day holds one dinner.
  const today = new Date(2090 + Math.floor(Math.random() * 100), 0, 1);
  today.setDate(today.getDate() + ((8 - today.getDay()) % 7) + 7 * Math.floor(Math.random() * 52));
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, "0");
  const dd = String(today.getDate()).padStart(2, "0");
  const week = `${yyyy}-${mm}-${dd}`;
  await page.goto(`/plan?week=${week}`);
  const label = today.toLocaleDateString("en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const day = page.getByRole("region", { name: label });
  const dinner = day.getByRole("form", { name: /A meal on/ });
  await clickUntil(() => day.getByRole("button", { name: "Add a meal" }).click(), dinner);
  await dinner.getByLabel("Dish 1: recipe").selectOption({ label: recipe });
  await dinner.getByRole("button", { name: "Save meal" }).click();
  await expect(day.getByRole("link", { name: recipe })).toBeVisible();
  const waiting = page.getByRole("listitem", { name: takeaway });
  await waiting.getByRole("button", { name: "Put on the plan" }).click();
  const accept = page.getByRole("form", {
    name: `Put ${takeaway} on the plan`,
  });
  await accept.getByLabel("Day").fill(week);
  await accept.getByLabel("Meal").fill("Lunch");
  await accept.getByRole("button", { name: "Save meal" }).click();
  await expect(day.getByLabel("Lunch")).toContainText(takeaway);
  await expect(page.getByRole("listitem", { name: takeaway })).toHaveCount(0);

  // The calendar shows the week's meals, read-only, linking to the plan (FR-39).
  await page.goto(`/?week=${week}`);
  await expect(page.getByRole("link", { name: `Dinner: ${recipe}` })).toBeVisible();
  await expect(page.getByRole("link", { name: `Lunch: ${takeaway}` })).toBeVisible();

  // Making the list: the recipe's ingredients are suggested with what they are for (FR-11).
  await page.goto(`/plan?week=${week}`);
  await page.getByRole("link", { name: "Make the grocery list" }).click();
  const suggested = page.getByRole("region", { name: "Suggested items" });
  const onionRow = suggested.getByRole("listitem").filter({ hasText: onion });
  await expect(onionRow).toContainText(`1.5 cup for ${recipe} (${label})`);
  await clickUntil(
    () => onionRow.getByRole("button", { name: `Add ${onion}` }).click(),
    onionRow.getByText("On the list"),
  );
  await expect(rowIn(page.getByRole("region", { name: "To get" }), onion)).toBeVisible();

  // Removing the recipe warns about the planned dinner; the dinner keeps its name (FR-31).
  await page.goto("/recipes");
  await page.getByLabel("Find recipes by name").fill(recipe);
  await page.getByRole("link", { name: new RegExp(recipe) }).click();
  await clickUntil(
    () => page.getByRole("button", { name: "Remove", exact: true }).click(),
    page.getByRole("alertdialog", { name: "Remove this recipe?" }),
  );
  await expect(page.getByRole("alertdialog")).toContainText(
    "Planned meals use this recipe: Dinner on",
  );
  await page.getByRole("button", { name: `Remove ${recipe}` }).click();
  await expect(page).toHaveURL(/\/recipes(\?.*)?$/);
  await page.goto(`/plan?week=${week}`);
  await expect(page.getByRole("region", { name: label })).toContainText(recipe);
  await expect(
    page.getByRole("region", { name: label }).getByRole("link", { name: recipe }),
  ).toHaveCount(0);
});
