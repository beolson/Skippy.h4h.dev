import { expect, type Page, test } from "@playwright/test";

// The dev server compiles the page's code on first use, so hydration can take a while.
test.setTimeout(120_000);

/**
 * Adds a member on the picker, as the first visit does. Typing before React has hydrated the page
 * is lost, so it types again until the form takes it. It clears the field first: React treats the
 * same text typed again as no change.
 */
const addMember = async (page: Page, name: string) => {
  await page.goto("/");
  const input = page.getByLabel(/Your name|Someone new/);
  const add = page.getByRole("button", { name: "Add" });
  await expect(async () => {
    await input.fill("");
    await input.fill(name);
    await expect(add).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 60_000 });
  await add.click();
  await expect(page.getByTestId("current-member")).toHaveText(name);
};

/**
 * The shared calendar, with no provider linked: a member picks themselves, then adds, changes,
 * deletes and restores an event of their own. The database outlives a run, so names are unique.
 */
test("a member adds, changes, deletes and restores an event", async ({ page }) => {
  const run = Date.now().toString(36);
  const name = `Tester ${run}`;
  const title = `Swim ${run}`;

  await addMember(page, name);

  // Add an event today, for the new member.
  await page.getByRole("button", { name: "New event" }).click();
  const editor = page.getByRole("complementary", { name: "New event" });
  await editor.getByLabel("Title").fill(title);
  await editor.getByRole("button", { name: "Add event" }).click();
  const chip = page.getByRole("button", { name: new RegExp(title) });
  await expect(chip).toBeVisible();
  await expect(chip).toContainText(name);

  // Change it: the history shows the change.
  await chip.click();
  const event = page.getByRole("complementary", { name: "Event" });
  await expect(event.getByLabel("Title")).toHaveValue(title);
  await event.getByLabel("Where").fill("The pool");
  await event.getByRole("button", { name: "Save" }).click();
  await expect(event.getByText("location")).toBeVisible();

  // Delete it: it leaves the calendar, and comes back with "Show deleted".
  await event.getByRole("button", { name: "Delete" }).click();
  await expect(event.getByRole("heading", { name: "Deleted event" })).toBeVisible();
  await event.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: new RegExp(title) })).toHaveCount(0);
  // The checkbox follows the URL, so it changes once the navigation is done.
  await page.getByLabel("Show deleted").click();
  await expect(page.getByLabel("Show deleted")).toBeChecked();
  await page.getByRole("button", { name: new RegExp(title) }).click();
  const deleted = page.getByRole("complementary", { name: "Event" });
  await deleted.getByRole("button", { name: "Restore" }).click();
  await expect(deleted.getByRole("heading", { name: "Event", exact: true })).toBeVisible();
});

test("the accounts page offers to link Google and iCloud", async ({ page }) => {
  await addMember(page, `Linker ${Date.now().toString(36)}`);
  await page.getByRole("link", { name: "Accounts" }).click();
  await expect(page.getByRole("heading", { name: "Your calendar accounts" })).toBeVisible();
  await page.getByRole("button", { name: "Link iCloud Calendar" }).click();
  await expect(page.getByLabel("App-specific password")).toBeVisible();
});
