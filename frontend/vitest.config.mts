import path from "node:path";
import { defineConfig } from "vitest/config";

// Unit + integration tests (jsdom). End-to-end tests live in tests/e2e and
// run with Playwright (`pnpm test:e2e`), not Vitest.
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname) },
  },
  oxc: {
    jsx: { runtime: "automatic" },
  },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.{ts,tsx}", "tests/integration/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
    restoreMocks: true,
  },
});
