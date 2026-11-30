// @ts-check
// Mutation testing logika inti desktop (spec Tahap 6 §10): modul murni di src/core, tanpa Electron.
/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
  // pnpm tidak meng-hoist plugin di samping @stryker-mutator/core, jadi dicantumkan eksplisit.
  plugins: ["@stryker-mutator/vitest-runner", "@stryker-mutator/typescript-checker"],
  testRunner: "vitest",
  vitest: { related: false },
  checkers: ["typescript"],
  tsconfigFile: "tsconfig.json",
  mutate: ["src/core/**/*.ts", "!src/core/**/*.test.ts"],
  coverageAnalysis: "perTest",
  thresholds: { high: 90, low: 80, break: 80 },
  reporters: ["html", "json", "clear-text", "progress"],
  htmlReporter: { fileName: "reports/mutation/index.html" },
  jsonReporter: { fileName: "reports/mutation/mutation.json" },
  incremental: true,
  incrementalFile: "reports/stryker-incremental.json",
  ignorePatterns: ["allure-results", "out", "release", "reports"],
};
