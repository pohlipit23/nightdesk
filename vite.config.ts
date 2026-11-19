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
  // ND_E2E flips FIXTURE_MODE for the Playwright build only. Production vars stay in wrangler.jsonc.
  plugins: [
    react(),
    tailwindcss(),
    cloudflare(process.env.ND_E2E === "true" ? { config: { vars: { FIXTURE_MODE: "true" } } } : {}),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(process.env.GITHUB_SHA ?? "dev"),
    __TURNSTILE_SITE_KEY__: JSON.stringify(turnstileSiteKey(command)),
  },
}));
