import { writeFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// ND_E2E_PORT lets parallel worktrees run e2e side by side without reusing each other's server.
const PORT = Number(process.env.ND_E2E_PORT ?? 4173);

// Secrets for the preview Worker come from .dev.vars.e2e (gitignored) through CLOUDFLARE_ENV=e2e.
// FIXTURE_MODE is a var, set through ND_E2E in vite.config.ts. Test keys only.
const e2eVars = {
  FIXTURE_MODE: "true",
  TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
  SESSION_SECRET: "e2e-session-secret-0123456789abcdef",
  PARTNER_API_KEY: "e2e-partner-key",
  PARTNER_API_BASE_URL: "https://partner.invalid/v1",
};
writeFileSync(".dev.vars.e2e", Object.entries(e2eVars).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  // No reduced motion unless a test emulates it itself: the host's own setting never decides (a Windows machine with
  // Animation effects off reports `prefers-reduced-motion: reduce`). Since the owner's ruling of 2026-11-22 the site
  // ignores that setting too; the tests that emulate it check that Witching Hour still plays.
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", reducedMotion: "no-preference" },
  // The timing budgets in performance.spec.ts run last, one test at a time, on a machine no other browser is using:
  // headless Chromium rasterises the hall in software, and beside other workers that raster time (not the app) decides
  // when a walk's transition starts. To run that file alone without the rest first, add --no-deps.
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, testIgnore: /performance\.spec\.ts/ },
    { name: "performance", use: { ...devices["Desktop Chrome"] }, testMatch: /performance\.spec\.ts/, dependencies: ["chromium"], workers: 1 },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { CLOUDFLARE_ENV: "e2e", ND_E2E: "true" },
  },
});



