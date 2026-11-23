import { defineConfig, devices } from "@playwright/test";

const origin = process.env.PRAXISRX_E2E_ORIGIN || "http://127.0.0.1:8080";
// CI sets this so each Playwright run owns its synthetic server. A server
// started in an earlier Actions step is stopped when that step's console
// closes (Windows delivers a console close signal), so it cannot be shared.
const serverCommand = process.env.PRAXISRX_E2E_SERVER_COMMAND;
const touchDevices = /touch-devices\.spec\.ts$/;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: origin,
    trace: "retain-on-failure",
  },
  webServer: serverCommand
    ? {
        command: serverCommand,
        url: `${origin}/api/v1/health`,
        reuseExistingServer: true,
        timeout: 60000,
        stdout: "pipe",
        stderr: "pipe",
      }
    : undefined,
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: touchDevices,
    },
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
      testIgnore: touchDevices,
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
      testIgnore: touchDevices,
    },
    // Phones and tablets with touch input, in the engines they ship with.
    {
      name: "touch-iphone",
      use: { ...devices["iPhone 13"] },
      testMatch: touchDevices,
    },
    {
      name: "touch-ipad",
      use: { ...devices["iPad (gen 7)"] },
      testMatch: touchDevices,
    },
    {
      name: "touch-android-phone",
      use: { ...devices["Pixel 7"] },
      testMatch: touchDevices,
    },
    {
      name: "touch-android-tablet",
      use: { ...devices["Galaxy Tab S4"] },
      testMatch: touchDevices,
    },
  ],
});
