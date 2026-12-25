import { defineConfig } from "@playwright/test";
/** Runs against an already running, seeded stack. See docs/TESTING.md. */
export default defineConfig({
  testDir: "./specs", timeout: 45_000, expect: { timeout: 10_000 }, fullyParallel: true, workers: Number(process.env.E2E_WORKERS ?? 4), retries: 0,
  reporter: [["list"]], outputDir: process.env.E2E_OUT ?? "./test-results",
  // E2E_CHANNEL=chrome uses an installed Chrome instead of the browser Playwright downloads.
  use: { channel: process.env.E2E_CHANNEL || undefined, baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000", actionTimeout: 12_000, trace: "retain-on-failure", permissions: ["microphone", "camera"],
    launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] } },
});
