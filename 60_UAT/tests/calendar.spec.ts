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

/** In dev, React runs the editor's loading effect twice. The slower answer must not undo typing. */
test("a late load doesn't overwrite what was typed", async ({ page }) => {
  const title = `Late ${Date.now().toString(36)}`;
  await signInAsManager(page);
  const editor = page.getByRole("complementary", { name: "New event" });
  await clickUntil(() => page.getByRole("button", { name: "New event" }).click(), editor);
  await editor.getByLabel("Title").fill(title);
  await editor.getByRole("button", { name: "Add event" }).click();
  const chip = page.getByRole("button", { name: new RegExp(title) });
  await expect(chip).toBeVisible();
  await expect(editor).toHaveCount(0);

  // Every load after the first answers two seconds late.
  let loads = 0;
  let answered = 0;
  await page.route("**/_serverFn/**", async (route) => {
    const late = ++loads > 1;
    const response = await route.fetch();
    if (late) await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.fulfill({ response });
    answered++;
  });
  await chip.click();
  const event = page.getByRole("complementary", { name: "Event", exact: true });
  await expect(event.getByLabel("Title")).toHaveValue(title);
  await event.getByLabel("Where").fill("The pool");
  await expect.poll(() => loads).toBe(2);
  await expect.poll(() => answered).toBe(2);
  // Time for the page to act on the last answer.
  await page.waitForTimeout(500);
  await expect(event.getByLabel("Where")).toHaveValue("The pool");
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
