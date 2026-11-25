import { readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";

// The real site key lives once, in wrangler.jsonc vars. The dev server and the e2e build use
// Cloudflare's test key (the real widget rejects localhost). A production build without a key fails.
function turnstileSiteKey(command: "build" | "serve"): string {
  if (command === "serve" || process.env.ND_E2E === "true") return TURNSTILE_TEST_SITE_KEY;
  const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, "")) as {
    vars?: { TURNSTILE_SITE_KEY?: string };
  };
  const key = process.env.TURNSTILE_SITE_KEY || config.vars?.TURNSTILE_SITE_KEY;
  if (!key) throw new Error("TURNSTILE_SITE_KEY is missing from wrangler.jsonc vars; refusing to build with the test key.");
  return key;
}

export default defineConfig(({ command }) => ({
  // ND_E2E flips FIXTURE_MODE and PAYMENT_PROVIDER for the Playwright build only, so the e2e walk can press Pay and book
  // from the fixture balance. Production vars stay in wrangler.jsonc (PAYMENT_PROVIDER is `test-balance` there since
  // task 2.4, so this override only keeps the e2e build independent of it). The suites that test the closed Pay control read a stay as `none` through `asPaymentNone` (e2e/stay-support.ts).
  plugins: [
    react(),
    tailwindcss(),
    cloudflare(
      process.env.ND_E2E === "true"
        ? {
            // The second e2e server (playwright.config.ts, the `stripe-test` project) is its own build, with
            // ND_E2E_PAYMENT_PROVIDER=stripe-test, in ND_E2E_OUTDIR. It is still fixture mode: the fixture gateway stands in
            // for Stripe. The values are baked into that build's wrangler.json, which `vite preview` reads.
            config: { vars: { FIXTURE_MODE: "true", PAYMENT_PROVIDER: process.env.ND_E2E_PAYMENT_PROVIDER === "stripe-test" ? "stripe-test" : "test-balance" } },
            // That second server keeps its own object state, so two workerd processes never share a storage directory.
            ...(process.env.ND_E2E_STATE ? { persistState: { path: process.env.ND_E2E_STATE } } : {}),
          }
        : {},
    ),
  ],
  ...(process.env.ND_E2E === "true" && process.env.ND_E2E_OUTDIR ? { build: { outDir: process.env.ND_E2E_OUTDIR } } : {}),
  define: {
    __APP_VERSION__: JSON.stringify(process.env.GITHUB_SHA ?? "dev"),
    __TURNSTILE_SITE_KEY__: JSON.stringify(turnstileSiteKey(command)),
  },
}));
