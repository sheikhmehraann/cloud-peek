import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const useLocalBuild = process.env.E2E_USE_DEV !== "1";
const skipBuild = process.env.E2E_SKIP_BUILD === "1";

function webServerCommand(): string {
  if (!useLocalBuild) return `npm run dev -- -p ${PORT}`;
  if (skipBuild) return "node scripts/start-standalone.mjs";
  return "npm run build && node scripts/start-standalone.mjs";
}

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  webServer: {
    command: webServerCommand(),
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: {
      PORT: String(PORT),
      SESSION_SECRET: "e2e-test-secret-that-is-long-enough-for-hmac",
      DATABASE_URL: "sqlite:./.data/e2e.db",
      NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${PORT}`,
      // Keep admin mutations open for the suite even when the developer's
      // local .env sets ADMIN_TOKEN.
      ADMIN_TOKEN: "",
    },
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.CI ? undefined : "chrome",
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
