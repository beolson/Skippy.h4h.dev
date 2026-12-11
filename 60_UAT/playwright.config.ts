import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.UAT_BASE_URL;
if (!baseURL) {
  throw new Error("UAT_BASE_URL is not set. Run the tests with `just uat`.");
}

export default defineConfig({
  testDir: "./tests",
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL, ignoreHTTPSErrors: true, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
});
