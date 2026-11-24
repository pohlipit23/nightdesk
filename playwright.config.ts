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
  // ubuntu-latest for a public repo has 4 vCPUs. Headless Chromium draws the 3D hall in software, and a second browser on
  // the runner starved the walk-in's frames (Deploy run 45365825818: one frame in a 1.6 s move, twice). One browser per
  // runner keeps the frame and timing checks honest; CI gets its speed from sharding across 8 runners (ci.yml).
  workers: process.env.CI ? 1 : undefined,
  // Each shard writes a blob report; the e2e-report job in ci.yml merges them into one HTML report.
  reporter: process.env.CI ? [["github"], ["blob"]] : "list",
  // No reduced motion unless a test emulates it itself: the host's own setting never decides (a Windows machine with
  // Animation effects off reports `prefers-reduced-motion: reduce`). Since the owner's ruling of 2026-11-22 the site
  // ignores that setting too; the tests that emulate it check that Witching Hour still plays.
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", reducedMotion: "no-preference" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // In CI the typecheck job already runs `tsc -b`, so each e2e shard builds without repeating it.
    command: `${process.env.CI ? "npx vite build && node scripts/check-bundle-size.mjs" : "npm run build"} && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { CLOUDFLARE_ENV: "e2e", ND_E2E: "true" },
  },
});



