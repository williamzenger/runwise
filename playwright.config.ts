import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 60000,
  use: { baseURL: "http://127.0.0.1:18767", channel: process.env.CI ? undefined : "chrome" },
  webServer: ["18767", "18768"].map((port) => ({
    command: "npm start",
    env: { PORT: port, RUNWISE_MODE: "sqlite", RUNWISE_DB: ":memory:" },
    url: "http://127.0.0.1:" + port + "/api/status",
    reuseExistingServer: false,
  })),
});
