import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { clickUntil, signInAs, signInAsManager } from "./sign-in.ts";

// The dev server compiles each page's code on first use, so hydration can take a while.
test.setTimeout(300_000);

/** Today, as the browser's date input writes it. */
const todayKey = () => {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/** A member the manager invites, signed in in a browser of their own. */
const inviteMember = async (page: Page, browser: Browser, name: string, email: string) => {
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
  await expect(memberPage.getByTestId("current-member")).toHaveText(name, { timeout: 60_000 });
  return { context, page: memberPage };
};

/**
 * Opens a page with the todo form, and types the title once the page has hydrated: the Add
 * button is enabled only then.
 */
const startTodo = async (page: Page, path: string, title: string) => {
  await page.goto(path);
  const form = page.getByRole("form", { name: "Add a todo" });
  await expect(async () => {
    // Typed before hydration, the text stays in the field but not in React's state: clear it
    // first, so each try is a change React sees.
    await form.getByLabel("Title").fill("");
    await form.getByLabel("Title").fill(title);
    await expect(form.getByRole("button", { name: /^(Add|Suggest)$/ })).toBeEnabled({
      timeout: 1_000,
    });
  }).toPass({ timeout: 60_000 });
  return form;
};

/** Opens the form's "More" fields. */
const more = async (form: Locator) => {
  await clickUntil(() => form.locator("summary").click(), form.getByLabel("Note"));
};

const row = (scope: Page | Locator, title: string) =>
  scope.getByRole("listitem", { name: title, exact: true });

/**
 * A reward from start to finish: a manager assigns a todo with a reward and a due date (FR-9,
 * FR-17); the member checks it off and it waits (FR-18); the manager approves it, which raises the
 * member's balance, and a payment lowers it (FR-22, FR-23); the member sees only their own
 * balance and entries (FR-26). The todo shows on the calendar in the member's color, and opens
 * from there (FR-43, FR-44).
 */
test("a member earns a reward for an assigned todo and is paid", async ({ page, browser }) => {
  const run = Date.now().toString(36);
  const kidName = `Kid ${run}`;
  const rake = `Rake leaves ${run}`;

  await signInAsManager(page);
  const kid = await inviteMember(page, browser, kidName, `kid-${run}@skippy.test`);

  const form = await startTodo(page, "/todos", rake);
  await form.getByLabel("For").selectOption({ label: `Assign to ${kidName}` });
  await more(form);
  await form.getByLabel("Kind of date").selectOption("due");
  await form.getByLabel("Date", { exact: true }).fill(todayKey());
  await form.getByLabel("Reward").fill("2.50");
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(form.getByLabel("Title")).toHaveValue("");

  // The member has it, with its reward, and checks it off: it waits for approval.
  await kid.page.goto("/todos");
  const kidsRake = row(kid.page.getByRole("region", { name: "Your todos" }), rake);
  await expect(kidsRake).toContainText("$2.50");
  await expect(kidsRake).toContainText(`assigned by`);
  await clickUntil(
    () => kidsRake.getByRole("button", { name: "Check off" }).click(),
    kidsRake.getByText("Waiting for approval"),
  );

  // The calendar shows it on its due date; it opens from there.
  await page.goto("/");
  const onCalendar = page.getByRole("link", { name: `Todo: ${rake}` });
  await expect(onCalendar).toBeVisible();
  await onCalendar.click();
  await expect(page.getByRole("article", { name: rake })).toBeVisible();

  // The manager approves it from the waiting list; the balance rises by its reward.
  await page.goto("/rewards");
  const waiting = row(page.getByRole("region", { name: "Waiting for approval" }), rake);
  await expect(async () => {
    if ((await waiting.count()) > 0) await waiting.getByRole("button", { name: "Approve" }).click();
    await expect(waiting).toHaveCount(0, { timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  const balance = row(page.getByRole("region", { name: "Balances" }), kidName);
  await expect(balance).toContainText("$2.50");

  // A payment of $2.00 leaves 50 cents.
  await balance.getByRole("button", { name: "Entries" }).click();
  const entry = page.getByRole("form", { name: "Record a payment or adjustment" });
  await entry.getByLabel("Amount").fill("2");
  await entry.getByLabel("Entry note").fill("Pocket money");
  await entry.getByRole("button", { name: "Record" }).click();
  await expect(balance).toContainText("$0.50");

  // The member sees their own balance and entries, and no one else's.
  await kid.page.goto("/rewards");
  await expect(kid.page.getByRole("heading", { name: "My balance" })).toBeVisible();
  const entries = kid.page.getByRole("region", { name: "Entries" });
  await expect(entries).toContainText(rake);
  await expect(entries).toContainText("Pocket money");
  await expect(row(kid.page.getByRole("region", { name: "Balances" }), kidName)).toContainText(
    "$0.50",
  );
  await expect(kid.page.getByRole("region", { name: "Waiting for approval" })).toHaveCount(0);
  await kid.context.close();
});

/**
 * Sharing the work: a member posts a todo up for grabs and another claims it (FR-13, FR-14); a
 * suggestion waits apart until accepted (FR-33, FR-34); a private list and its todos are hidden
 * from everyone else, managers included (FR-38); and a deleted todo can be restored (FR-6).
 */
test("members share todos, suggest them and keep a private list", async ({ page, browser }) => {
  const run = Date.now().toString(36);
  const helperName = `Helper ${run}`;
  const car = `Wash the car ${run}`;
  const bike = `Fix my bike ${run}`;
  const gift = `Buy a gift ${run}`;
  const secret = `Secret ${run}`;

  await signInAsManager(page);
  const helper = await inviteMember(page, browser, helperName, `helper-${run}@skippy.test`);

  // The manager posts one up for grabs; the helper claims it, and it joins their todos.
  let form = await startTodo(page, "/todos", car);
  await form.getByLabel("For").selectOption("post");
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(row(page.getByRole("region", { name: "Up for grabs" }), car)).toBeVisible();
  await helper.page.goto("/todos");
  const offered = row(helper.page.getByRole("region", { name: "Up for grabs" }), car);
  const mine = helper.page.getByRole("region", { name: "Your todos" });
  await clickUntil(() => offered.getByRole("button", { name: "Claim" }).click(), row(mine, car));
  await expect(row(mine, car)).toContainText("claimed");

  // The helper suggests a todo to the manager; it waits apart, and accepting makes it theirs.
  form = await startTodo(helper.page, "/todos", bike);
  const managerName = (await page.getByTestId("current-member").textContent()) ?? "";
  await form.getByLabel("For").selectOption({ label: `Suggest to ${managerName}` });
  await form.getByRole("button", { name: "Suggest" }).click();
  await expect(
    row(helper.page.getByRole("region", { name: "Your suggestions" }), bike),
  ).toBeVisible();
  await page.goto("/todos");
  const suggested = row(page.getByRole("region", { name: "Suggested to you" }), bike);
  await expect(suggested).toContainText(`from ${helperName}`);
  await clickUntil(
    () => suggested.getByRole("button", { name: "Accept" }).click(),
    row(page.getByRole("region", { name: "Your todos" }), bike),
  );

  // A private list: its todo shows to the helper, never to the manager looking at their todos.
  await helper.page.goto("/lists");
  const addList = helper.page.getByRole("form", { name: "Add a list" });
  await expect(async () => {
    await addList.getByLabel("List name").fill("");
    await addList.getByLabel("List name").fill(secret);
    await expect(addList.getByRole("button", { name: "Add list" })).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 60_000 });
  await addList.getByLabel("Private (only I can see it)").check();
  await addList.getByRole("button", { name: "Add list" }).click();
  await helper.page.getByRole("link", { name: secret }).click();
  form = await startTodo(helper.page, helper.page.url().replace(/^https?:\/\/[^/]+/, ""), gift);
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(row(helper.page.getByRole("list", { name: "Open" }), gift)).toBeVisible();

  await page.goto("/todos");
  // Picked before hydration, the choice goes nowhere: pick again until their todos show.
  await expect(async () => {
    await page.getByLabel("Whose todos").selectOption("Mine");
    await page.getByLabel("Whose todos").selectOption({ label: helperName });
    await expect(
      page.getByRole("heading", { name: `${helperName}'s todos`, level: 1 }),
    ).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({ timeout: 60_000 });
  await expect(row(page.getByRole("region", { name: `${helperName}'s todos` }), car)).toBeVisible();
  await expect(page.getByText(gift)).toHaveCount(0);
  await page.goto("/lists");
  await expect(page.getByRole("link", { name: secret })).toHaveCount(0);

  // The manager deletes the accepted todo, then restores it.
  await page.goto("/todos");
  await row(page.getByRole("region", { name: "Your todos" }), bike)
    .getByRole("link")
    .click();
  await clickUntil(
    () => page.getByRole("button", { name: "Delete", exact: true }).click(),
    page.getByRole("heading", { name: "Your todos", level: 1 }),
  );
  const deleted = page.locator("details", { hasText: "Recently deleted" });
  await deleted.locator("summary").click();
  await row(deleted, bike).getByRole("button", { name: "Restore" }).click();
  await expect(row(page.getByRole("region", { name: "Your todos" }), bike)).toBeVisible();
  await helper.context.close();
});

/**
 * Changes that don't land: an edit made from a version someone else has since changed is refused,
 * and the todo shows as it is now (FR-8); a change made with no connection says it wasn't saved,
 * and the todo isn't shown as done (FR-7).
 */
test("a stale or unsaved change is refused, and the todo shows as it is", async ({ page }) => {
  const run = Date.now().toString(36);
  const fence = `Paint the fence ${run}`;
  await signInAsManager(page);

  const form = await startTodo(page, "/todos", fence);
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(row(page.getByRole("region", { name: "Your todos" }), fence)).toBeVisible();
  const href = await row(page.getByRole("region", { name: "Your todos" }), fence)
    .getByRole("link")
    .getAttribute("href");

  // Two tabs open the same todo, and both start changing it.
  const other = await page.context().newPage();
  const openEditor = async (tab: Page) => {
    await tab.goto(href ?? "");
    const editor = tab.getByRole("form", { name: "Change the todo" });
    await clickUntil(() => tab.getByRole("button", { name: "Change" }).click(), editor);
    return editor;
  };
  const first = await openEditor(page);
  const second = await openEditor(other);
  await first.getByLabel("Title").fill(`${fence} white`);
  await first.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("article", { name: `${fence} white` })).toBeVisible();

  await second.getByLabel("Title").fill(`${fence} green`);
  await second.getByRole("button", { name: "Save" }).click();
  await expect(other.getByRole("alert")).toContainText("Someone changed this todo");
  await expect(second).toHaveCount(0);
  await expect(other.getByRole("link", { name: `${fence} white` })).toBeVisible();
  await other.close();

  // With no connection, checking it off says it wasn't saved, and it stays open.
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Check off" }).click();
  await expect(page.getByRole("alert")).toContainText("wasn't saved");
  await expect(page.getByRole("button", { name: "Check off" })).toBeVisible();
  await page.context().setOffline(false);
});
