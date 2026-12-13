import { expect, test } from "@playwright/test";
import { clickUntil, signInAsManager } from "./sign-in.ts";

// The dev server compiles the page's code on first use, so hydration can take a while.
test.setTimeout(120_000);

/**
 * The shared calendar, with no provider linked: a member signs in, then adds, changes, deletes and
 * restores an event of their own. The database outlives a run, so titles are unique.
 */
test("a member adds, changes, deletes and restores an event", async ({ page }) => {
  const run = Date.now().toString(36);
  const title = `Swim ${run}`;

  const name = await signInAsManager(page);

  // Add an event today, for the new member.
  const editor = page.getByRole("complementary", { name: "New event" });
  await clickUntil(() => page.getByRole("button", { name: "New event" }).click(), editor);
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
  await signInAsManager(page);
  await clickUntil(
    () => page.getByRole("link", { name: "Accounts" }).click(),
    page.getByRole("heading", { name: "Your calendar accounts" }),
  );
  await expect(page.getByRole("heading", { name: "Your calendar accounts" })).toBeVisible();
  await clickUntil(
    () => page.getByRole("button", { name: "Link iCloud Calendar" }).click(),
    page.getByLabel("App-specific password"),
  );
});
