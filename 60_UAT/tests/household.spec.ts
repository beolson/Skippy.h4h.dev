import { expect, test } from "@playwright/test";
import { clickUntil, signInAs, signInAsManager } from "./sign-in.ts";

// The dev server compiles the page's code on first use, so hydration can take a while.
test.setTimeout(180_000);

/**
 * The household, end to end through dev sign-in (the local directory stands in for Entra): a
 * manager adds and invites a member with a color, the member signs in, a stranger can't, and once
 * removed the member is out at their next request. The database outlives a run, so names are
 * unique.
 */
test("a manager invites, colors and removes a member", async ({ page, browser }) => {
  const run = Date.now().toString(36);
  const kidName = `Kid ${run}`;
  const kidEmail = `kid-${run}@skippy.test`;

  await signInAsManager(page);
  await page.goto("/household");
  const add = page.getByRole("complementary", { name: "Add member" });
  await clickUntil(() => page.getByRole("button", { name: "Add member" }).click(), add);
  await add.getByLabel("Name").fill(kidName);
  await add.getByLabel("Email").fill(kidEmail);
  await add.getByLabel("Violet").check({ force: true });
  await add.getByRole("button", { name: "Add and invite" }).click();
  const row = page.getByRole("listitem").filter({ hasText: kidName });
  await expect(row).toContainText(`${kidEmail} · Invited`);

  // The member signs in, in a browser of their own.
  const kid = await browser.newContext();
  const kidPage = await kid.newPage();
  await signInAs(kidPage, kidEmail);
  await expect(kidPage.getByTestId("current-member")).toHaveText(kidName, { timeout: 60_000 });
  await page.reload();
  await expect(row).toContainText(`${kidEmail} · Signed in`);

  // Their color is what the manager chose; a member can't manage the household.
  await kidPage.goto("/household");
  await expect(kidPage.getByText("Only a household manager can")).toBeVisible();
  await expect(kidPage.getByRole("button", { name: "Add member" })).toHaveCount(0);

  // Someone who wasn't invited is turned away.
  const stranger = await browser.newContext();
  const strangerPage = await stranger.newPage();
  await signInAs(strangerPage, `stranger-${run}@skippy.test`);
  await expect(strangerPage.getByRole("alert")).toContainText("haven't been invited");
  await stranger.close();

  // Removed, keeping their events: their next request goes to sign in, and they can't come back.
  const edit = page.getByRole("complementary", { name: `Edit ${kidName}` });
  await clickUntil(() => page.getByRole("button", { name: `Edit ${kidName}` }).click(), edit);
  await expect(edit.getByLabel("Violet")).toBeChecked();
  await edit.getByRole("button", { name: `Remove ${kidName}…` }).click();
  await edit.getByLabel("Keep their events on the calendar").check();
  await edit.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: kidName })).toHaveCount(0);

  await kidPage.goto("/");
  await expect(kidPage).toHaveURL(/\/sign-in/);
  await signInAs(kidPage, kidEmail);
  await expect(kidPage.getByRole("alert")).toContainText("no longer a member");
  await kid.close();
});

/** Server functions check the session themselves: a route guard alone wouldn't stop a direct call. */
test("a server function refuses a caller who isn't signed in", async ({ page, playwright }) => {
  await signInAsManager(page);
  await page.goto("/household");
  // Hydrated (the panel opens), so the link below navigates in the browser, not by a page load.
  const add = page.getByRole("complementary", { name: "Add member" });
  await clickUntil(() => page.getByRole("button", { name: "Add member" }).click(), add);
  await add.getByRole("button", { name: "Close" }).click();
  // A client-side navigation to the calendar calls its server functions: getSession (public)
  // and getEvents (not).
  const calls: Array<string> = [];
  page.on("request", (request) => {
    if (request.url().includes("/_serverFn/")) calls.push(request.url());
  });
  await page.getByRole("link", { name: "Calendar" }).click();
  await expect(page.getByRole("button", { name: "New event" })).toBeVisible();
  expect(calls.length).toBeGreaterThan(0);

  const anonymous = await playwright.request.newContext();
  const answers = await Promise.all(
    calls.map(async (url) => {
      const headers = { Origin: new URL(url).origin };
      const signedIn = await page.request.get(url, { headers });
      const refused = await anonymous.get(url, { headers });
      // A server function's error comes back serialized, with status 200: read the body.
      const denied = (await refused.text()).includes("Sign in to continue.");
      return {
        signedIn: signedIn.ok() && !(await signedIn.text()).includes("Sign in to continue."),
        anonymous: !denied,
      };
    }),
  );
  await anonymous.dispose();
  // Each works for the member; at least one (getEvents) refuses someone who isn't signed in.
  expect(answers.every((each) => each.signedIn)).toBe(true);
  expect(answers.some((each) => !each.anonymous)).toBe(true);
});

test("a manager removes several members at once", async ({ page }) => {
  const run = Date.now().toString(36);
  const names = [`Bulk A ${run}`, `Bulk B ${run}`];
  await signInAsManager(page);
  await page.goto("/household");
  for (const name of names) {
    const add = page.getByRole("complementary", { name: "Add member" });
    await clickUntil(() => page.getByRole("button", { name: "Add member" }).click(), add);
    await add.getByLabel("Name").fill(name);
    await add.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
  }

  // Both, and the manager themselves: they're refused, the others go.
  await page.getByRole("button", { name: "Select", exact: true }).click();
  for (const name of names) await page.getByLabel(`Select ${name}`).check();
  const me = (await page.getByTestId("current-member").textContent()) ?? "";
  await page.getByLabel(`Select ${me}`).check();
  const bulk = page.getByRole("region", { name: "Selected members" });
  await expect(bulk).toContainText("3 selected");
  await bulk.getByRole("button", { name: "Remove…" }).click();
  await bulk.getByLabel("Keep their events on the calendar").check();
  await bulk.getByRole("button", { name: "Remove 3" }).click();

  await expect(bulk.getByRole("status")).toContainText("Removed 2 of 3.");
  await expect(bulk.getByRole("status")).toContainText(`${me}:`);
  for (const name of names) {
    await expect(page.getByRole("listitem").filter({ hasText: name })).toHaveCount(0);
  }
  await expect(page.getByRole("listitem").filter({ hasText: `${me} (you)` })).toBeVisible();
});
