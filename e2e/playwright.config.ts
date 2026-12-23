import { defineConfig, devices } from "@playwright/test";

const chromiumExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const API_PORT = process.env.E2E_API_PORT ?? "18080";
const WEB_PORT = process.env.E2E_WEB_PORT ?? "15173";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
  ],
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: process.env.CI ? "retain-on-failure" : "off",
    launchOptions: chromiumExecutable
      ? { executablePath: chromiumExecutable }
      : undefined,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: `rm -f /tmp/gjsoftware_e2e.db* && GJ_BIND_ADDR=127.0.0.1:${API_PORT} GJ_DB_PATH=/tmp/gjsoftware_e2e.db GJ_DATA_KEY=e2e-test-aes256-key cargo run -p gjsoftware-backend`,
      cwd: "..",
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `VITE_API_BASE_URL=http://127.0.0.1:${API_PORT}/api npm run dev -- --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      cwd: "../frontend",
      url: `http://127.0.0.1:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
