import { defineConfig } from "@playwright/test";
const server = { cwd: "../..", timeout: 15000 };
export default defineConfig({
  testDir: ".",
  outputDir: "../../test-results/android",
  workers: 1,
  reporter: process.env.CI ? [["list"], ["github"]] : undefined,
  timeout: 45000,
  use: {
    // A step that cannot happen says which one, instead of the whole journey.
    actionTimeout: 8000,
    baseURL: "http://127.0.0.1:5175",
    channel: process.env.PW_CHANNEL || undefined,
    screenshot: "only-on-failure",
    trace: process.env.CI ? "retain-on-failure" : "off",
    viewport: { width: 360, height: 780 },
    hasTouch: true,
  },
  webServer: [
    {
      ...server,
      command: "node --import tsx apps/api/src/server.ts",
      url: "http://127.0.0.1:5174/v1/session",
    },
    {
      ...server,
      command: "node tooling/android-web.mjs",
      url: "http://127.0.0.1:5175",
    },
  ],
});
