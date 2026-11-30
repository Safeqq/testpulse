import { defineConfig } from "@playwright/test";

// Smoke aplikasi terpaket (spec Tahap 6 §10): dijalankan setelah `pnpm run pack` di Windows, macOS, dan Ubuntu.
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  timeout: 90_000,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["junit", { outputFile: "../../allure-results/junit-desktop-smoke.xml" }]] : "list",
});
