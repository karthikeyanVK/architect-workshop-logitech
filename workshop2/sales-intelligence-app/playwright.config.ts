import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  reporter: "line",
  use: {
    baseURL: "http://localhost:3000",
    screenshot: { mode: "only-on-failure", fullPage: true },
    video: "off",
  },
  outputDir: "verification/screenshots",
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  // Do not spin up a web server — the app must already be running on port 3000.
  // Run: npm run dev (in a separate terminal) before running e2e tests.
});
