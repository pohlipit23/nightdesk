import { writeFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// ND_E2E_PORT lets parallel worktrees run e2e side by side without reusing each other's server.
const PORT = Number(process.env.ND_E2E_PORT ?? 4173);
// The specs that need PAYMENT_PROVIDER=stripe-test (e2e/stripe-*.spec.ts) run against a second preview server that
// serves its own build with that one var changed (ND_E2E_PAYMENT_PROVIDER, read by vite.config.ts).
const STRIPE_PORT = PORT + 1;
const STRIPE_OUT_DIR = `.wrangler/e2e-stripe-${STRIPE_PORT}/dist`;
const STRIPE_SPECS = /stripe-[^/\\]*\.spec\.ts$/;
// The WebKit smoke walk runs only on a macOS runner on main (ci.yml, `npm run e2e:webkit`): Playwright's WebKit on Windows
// cannot draw 3D transforms and has no Web Audio, so it is no evidence of Safari. `npm run e2e` leaves it out.
const WEBKIT_SPEC = /webkit-smoke\.spec\.ts$/;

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
  // Locally the default (half the cores) put four software-drawing browsers on one machine and failed the same frame,
  // focus and timing checks under load (review 2026-11-26, F16). Two keep them honest; ND_E2E_WORKERS overrides.
  workers: process.env.CI ? 1 : Number(process.env.ND_E2E_WORKERS ?? 2),
  // Each shard writes a blob report; the e2e-report job in ci.yml merges them into one HTML report.
  reporter: process.env.CI ? [["github"], ["blob"]] : "list",
  // No reduced motion unless a test emulates it itself: the host's own setting never decides (a Windows machine with
  // Animation effects off reports `prefers-reduced-motion: reduce`). Since the owner's ruling of 2026-11-22 the site
  // ignores that setting too; the tests that emulate it check that Witching Hour still plays.
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", reducedMotion: "no-preference" },
  projects: [
    { name: "chromium", testIgnore: [STRIPE_SPECS, WEBKIT_SPEC], use: { ...devices["Desktop Chrome"] } },
    { name: "stripe-test", testMatch: STRIPE_SPECS, use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${STRIPE_PORT}` } },
    { name: "webkit-smoke", testMatch: WEBKIT_SPEC, use: { ...devices["Desktop Safari"] } },
  ],
  // Two servers, each its own build, because the Worker's vars are baked into a build (vite.config.ts). They start in
  // this order, one after the other: `vite preview` reads the build it serves from .wrangler/deploy/config.json, which
  // every build rewrites, so the stripe-test server must be up before the main build starts. The main one is last, which
  // leaves that file pointing at dist/. scripts/predeploy-guard.mjs follows the same file, so an e2e build is never deployed.
  webServer: [
    {
      command: `npx vite build && npx vite preview --port ${STRIPE_PORT} --strictPort`,
      url: `http://localhost:${STRIPE_PORT}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: {
        CLOUDFLARE_ENV: "e2e",
        ND_E2E: "true",
        ND_E2E_PAYMENT_PROVIDER: "stripe-test",
        ND_E2E_OUTDIR: STRIPE_OUT_DIR,
        ND_E2E_STATE: `${STRIPE_OUT_DIR}/../state`,
      },
    },
    {
      // In CI the typecheck job already runs `tsc -b`, so each e2e shard builds without repeating it.
      command: `${process.env.CI ? "npx vite build && node scripts/check-bundle-size.mjs" : "npm run build"} && npx vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: { CLOUDFLARE_ENV: "e2e", ND_E2E: "true" },
    },
  ],
});
