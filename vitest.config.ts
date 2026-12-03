import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests require fixture mode. An explicit other value is kept so the setup guard can fail the run.
const fixtureMode = process.env.FIXTURE_MODE ?? "true";

const define = {
  __APP_VERSION__: JSON.stringify("test"),
  __TURNSTILE_SITE_KEY__: JSON.stringify("1x00000000000000000000AA"),
};

export default defineConfig({
  test: {
    teardownTimeout: 30000,
    projects: [
      {
        define,
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
            // AI Search has no local mode, so the pool would open a remote session to the real instance for SITE_SEARCH.
            // Tests never reach the network: the agent search tests pass their own stub binding in the env.
            remoteBindings: false,
            miniflare: {
              bindings: {
                TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
                SESSION_SECRET: "test-session-secret-0123456789abcdef",
                PARTNER_API_KEY: "test-partner-key",
                PARTNER_API_BASE_URL: "https://partner.invalid/v1",
                FIXTURE_MODE: fixtureMode,
                // Bound here so the Worker tests walk the booking path whatever wrangler.jsonc says.
                PAYMENT_PROVIDER: "test-balance",
              },
            },
          }),
        ],
        test: {
          name: "worker",
          include: ["worker/**/*.test.ts"],
          setupFiles: ["./worker/test-setup.ts"],
        },
      },
      {
        define,
        test: {
          name: "node",
          environment: "node",
          include: ["shared/**/*.test.ts", "scripts/**/*.test.ts"],
          env: { FIXTURE_MODE: fixtureMode },
          setupFiles: ["./vitest.setup.node.ts"],
        },
      },
      {
        define,
        test: {
          name: "spa",
          // Slow, loaded machines starve jsdom tests; a longer wait changes no assertion.
          testTimeout: 30000,
          hookTimeout: 30000,
          environment: "jsdom",
          include: ["src/**/*.test.{ts,tsx}"],
          setupFiles: ["./src/test-setup.ts"],
        },
      },
    ],
  },
});
