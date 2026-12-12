import { expect, test } from "@playwright/test";

test("the home page is rendered on the server", async ({ page }) => {
  const response = await page.goto("/");

  // The initial HTML, before any script runs, must already contain the heading (SSR).
  expect(await response?.text()).toContain("Skippy");
  await expect(page.getByRole("heading", { name: "Skippy" })).toBeVisible();
});

test("the health check answers", async ({ request }) => {
  const response = await request.get("/health");
  expect(response.ok()).toBe(true);
  expect(await response.text()).toBe("ok");
});
