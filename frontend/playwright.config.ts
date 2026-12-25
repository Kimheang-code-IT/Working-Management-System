import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against the dev server in mock (demo) mode.
 * Uses the locally installed Google Chrome (no browser download); set
 * E2E_BASE_URL to test another running instance.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // Each test has its own browser storage, so they can run side by side.
  fullyParallel: true,
  workers: 4,
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chrome", use: { ...devices["Desktop Chrome"], channel: "chrome" } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "pnpm dev",
        url: baseURL,
        reuseExistingServer: true,
        timeout: 180_000,
      },
});
