import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  reporter: process.env.CI ? [["list"], ["github"]] : undefined,
  timeout: 45000,
  use: {
    baseURL: "http://127.0.0.1:5174",
    channel: process.env.PW_CHANNEL || undefined,
    screenshot: "only-on-failure",
    trace: process.env.CI ? "retain-on-failure" : "off",
  },
  webServer: {
    command: "node --import tsx apps/api/src/server.ts",
    url: "http://127.0.0.1:5174/v1/session",
    timeout: 15000,
  },
});
