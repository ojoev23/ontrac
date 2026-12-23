import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3101";

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL,
    channel: process.env.ONTRAC_CHROME === "1" ? "chrome" : undefined,
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3101",
    url: baseURL,
  },
});
