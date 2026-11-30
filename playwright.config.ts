import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.05,
      animations: "disabled",
    },
  },
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:8799",
    viewport: { width: 1440, height: 900 },
    timezoneId: "UTC",
    locale: "en-US",
  },
  webServer: {
    command: "node dist/server/src/server/cli.js --dir fixtures/obfuscated-dives --host 127.0.0.1 --port 8799",
    url: "http://127.0.0.1:8799/api/health",
    reuseExistingServer: !process.env["CI"],
    timeout: 15_000,
  },
});
