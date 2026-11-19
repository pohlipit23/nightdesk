import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";

export default defineConfig({
  // ND_E2E flips FIXTURE_MODE for the Playwright build only. Production vars stay in wrangler.jsonc.
  plugins: [
    react(),
    tailwindcss(),
    cloudflare(process.env.ND_E2E === "true" ? { config: { vars: { FIXTURE_MODE: "true" } } } : {}),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(process.env.GITHUB_SHA ?? "dev"),
    __TURNSTILE_SITE_KEY__: JSON.stringify(process.env.TURNSTILE_SITE_KEY || TURNSTILE_TEST_SITE_KEY),
  },
});


