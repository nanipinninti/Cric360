import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  workers: 1,
  timeout: 240000,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:5174",
    channel: process.env.PW_CHANNEL,
    deviceScaleFactor: 1,
  },
  webServer: {
    command: "node --import tsx apps/api/src/server.ts",
    cwd: process.cwd(),
    url: "http://127.0.0.1:5174/v1/session",
    reuseExistingServer: false,
    timeout: 15000,
  },
});
