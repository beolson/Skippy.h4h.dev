import { expect, type Page } from "@playwright/test";

/** The manager the apphost lets in without an invitation (BOOTSTRAP_MANAGER_EMAILS). */
export const managerEmail = "uat-manager@skippy.test";

/**
 * Signs in through dev sign-in, which only a dev build with AUTH_DEV_LOGIN has. The form is a
 * plain post, so it works before the page has hydrated.
 */
export const signInAs = async (page: Page, email: string) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Sign in as this email" }).click();
};

/** Signs in as the manager, and waits for the calendar. Their name is their email. */
export const signInAsManager = async (page: Page) => {
  await signInAs(page, managerEmail);
  await expect(page.getByTestId("current-member")).toBeVisible({ timeout: 60_000 });
  return (await page.getByTestId("current-member").textContent()) ?? "";
};

/**
 * Clicks until `opened` shows: a click before React has hydrated the page is lost, and the dev
 * server can take a while to compile a page's code.
 */
export const clickUntil = async (
  click: () => Promise<void>,
  opened: { isVisible(): Promise<boolean> },
) => {
  await expect(async () => {
    if (!(await opened.isVisible())) await click();
    expect(await opened.isVisible()).toBe(true);
  }).toPass({ timeout: 60_000 });
};
