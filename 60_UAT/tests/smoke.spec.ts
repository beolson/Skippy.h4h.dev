import { expect, type Page, test } from "@playwright/test";

/** Waits for the page to hydrate (the button enables), then submits the form. */
async function welcomeSlowly(page: Page, name: string) {
  const button = page.getByRole("button", { name: "Welcome slowly" });
  await expect(button).toBeEnabled();
  await page.getByLabel("Name").fill(name);
  await button.click();
}

test("home page shows a server-rendered welcome", async ({ page }) => {
  const response = await page.goto("/");

  // The initial HTML, before any script runs, must already contain the greeting (SSR).
  expect(await response?.text()).toContain("Hello, world!");
  await expect(page.getByRole("heading", { name: "Hello, world!" })).toBeVisible();
});

test("a slow welcome is delivered in the background by the worker", async ({ page }) => {
  // Unique, so earlier runs against the same database don't match.
  const name = `UAT ${Date.now()}`;
  await page.goto("/");
  await welcomeSlowly(page, name);

  // web stores it as pending and queues a delivery job; the worker's workflow waits 5 seconds,
  // then marks it delivered.
  const welcome = page.getByRole("listitem").filter({ hasText: `Hello, ${name}!` });
  await expect(welcome).toHaveAttribute("data-status", "pending");
  await expect(welcome).toHaveAttribute("data-status", "delivered", { timeout: 30_000 });
});

test("a blank name is rejected", async ({ page }) => {
  await page.goto("/");
  await welcomeSlowly(page, "   ");
  await expect(page.getByRole("alert")).toHaveText("The name is blank.");
});
