import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // JUnit XML untuk Allure (sama dengan paket lain); CI mengisi ALLURE_JOB agar berkas tidak bertabrakan.
    reporters: ["default", ["junit", { outputFile: `allure-results/junit-desktop-${process.env.ALLURE_JOB ?? "local"}.xml` }]],
    coverage: {
      provider: "v8",
      include: ["src/core/**/*.ts"],
      exclude: ["src/core/**/*.test.ts"],
      // Logika inti desktop (spec Tahap 6 §10): gate sama dengan domain API.
      thresholds: { lines: 80, branches: 80, functions: 80, statements: 80 },
    },
    projects: [
      {
        test: { name: "unit", environment: "node", include: ["src/**/*.test.ts"] },
      },
      {
        test: {
          name: "contract",
          environment: "node",
          include: ["test/contract/**/*.pact.test.ts"],
          globalSetup: ["test/contract/setup/global-setup.ts"],
          fileParallelism: false,
          testTimeout: 30000,
        },
      },
    ],
  },
});
