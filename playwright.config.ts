import { defineConfig, devices } from "@playwright/test";

const PORT = 3140, site = `http://localhost:${PORT}`;
/** The tests' own database. Some tests look into it, to see what was really saved. */
export const DATA = "data/e2e";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  use: { baseURL: site, actionTimeout: 10_000, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } }, testIgnore: /money|safety/ },
  ],
  webServer: {
    command: `rm -rf ${DATA} && npm run start -- --port ${PORT}`,
    url: site,
    env: { SITE_URL: site, DATA_DIR: DATA, DEMO_START_LIMIT: "5000", SIMULATOR_LATE_MS: "4000", STRIPE_SECRET_KEY: "" },
  },
});
