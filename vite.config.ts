import { readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { destinationFiles } from "./scripts/destination-pages.mjs";
import { CITIES } from "./shared/destinations/cities";
import { allPages, headTags, homeBody, hubArticle, llmsTxt, renderArticle, sitemapXml } from "./shared/destinations/render";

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

// The entry chunk is already the page's script, so a modulepreload for it from a lazy chunk makes Safari warn "preloaded
// but not used" (frontend review P5). Entry file names start with `index-`.
const ENTRY_CHUNK = /(^|\/)index-[^/]+\.js$/;

// Starts the first scene's files in parallel with the entry chunk (frontend review P2): the two latin fonts the first
// paint uses, and the search door chunk with its CSS. File names come from the bundle, so a rename cannot leave a dead
// link; a missing file fails the build.
function firstSceneHints(): Plugin {
  return {
    name: "nd-first-scene-hints",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return [];
        const names = Object.keys(bundle);
        const font = (pattern: RegExp): string => {
          const hit = names.find((n) => pattern.test(n));
          if (!hit) throw new Error(`First-scene preload: no built file matches ${pattern}`);
          return hit;
        };
        const fonts = [font(/^assets\/newsreader-latin-400-normal-[^/]+\.woff2$/), font(/^assets\/bodoni-moda-latin-700-normal-[^/]+\.woff2$/)];
        const door = Object.values(bundle).find((o) => o.type === "chunk" && o.name === "search-door");
        if (!door || door.type !== "chunk") throw new Error("First-scene preload: the search-door chunk was not built");
        const scripts = new Set<string>();
        const styles = new Set<string>();
        const walk = (fileName: string): void => {
          const chunk = bundle[fileName];
          if (!chunk || chunk.type !== "chunk" || scripts.has(fileName) || ENTRY_CHUNK.test(fileName)) return;
          scripts.add(fileName);
          for (const css of chunk.viteMetadata?.importedCss ?? []) styles.add(css);
          for (const dep of chunk.imports) walk(dep);
        };
        walk(door.fileName);
        return [
          ...fonts.map((href) => ({ tag: "link", attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: "", href: `/${href}` }, injectTo: "head" as const })),
          ...[...scripts].map((href) => ({ tag: "link", attrs: { rel: "modulepreload", crossorigin: "", "data-nd-first-scene": "", href: `/${href}` }, injectTo: "head" as const })),
          ...[...styles].map((href) => ({ tag: "link", attrs: { rel: "preload", as: "style", crossorigin: "", href: `/${href}` }, injectTo: "head" as const })),
        ];
      },
    },
  };
}
// The destination pages (.kiro/specs/destination-pages-seo, design component 3): static hotels.html and
// hotels/<slug>.html with the article in #root, sitemap.xml, llms.txt, and the home page's head and crawlable body.
// It runs after index.html is emitted with firstSceneHints' links (generateBundle, post), in the client build only, and
// emits through this.emitFile so an ND_E2E_OUTDIR build gets the files too. CITIES is parsed by zod when this config
// loads, so a broken city fails the build; anything missing fails it by name (scripts/destination-pages.mjs).
function destinationPages(): Plugin {
  return {
    name: "nd-destination-pages",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "client",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const lastmod = new Date().toISOString().slice(0, 10);
        const render = { headTags, renderArticle, hubArticle, homeBody, sitemapXml, llmsTxt, allPages };
        const { indexHtml, files } = destinationFiles({ bundle, cities: CITIES, render, lastmod });
        const index = bundle["index.html"];
        if (!index || index.type !== "asset") throw new Error("Destination pages: index.html was not emitted");
        index.source = indexHtml;
        for (const { fileName, source } of files) this.emitFile({ type: "asset", fileName, source });
      },
    },
  };
}

export default defineConfig(({ command }) => ({
  // ND_E2E flips FIXTURE_MODE and PAYMENT_PROVIDER for the Playwright build only, so the e2e walk can press Pay and book
  // from the fixture balance. Production vars stay in wrangler.jsonc (PAYMENT_PROVIDER is `test-balance` there since
  // task 2.4, so this override only keeps the e2e build independent of it). The suites that test the closed Pay control read a stay as `none` through `asPaymentNone` (e2e/stay-support.ts).
  plugins: [
    react(),
    tailwindcss(),
    firstSceneHints(),
    destinationPages(),
    cloudflare(
      process.env.ND_E2E === "true"
        ? {
            // The second e2e server (playwright.config.ts, the `stripe-test` project) is its own build, with
            // ND_E2E_PAYMENT_PROVIDER=stripe-test, in ND_E2E_OUTDIR. It is still fixture mode: the fixture gateway stands in
            // for Stripe. The values are baked into that build's wrangler.json, which `vite preview` reads.
            config: { vars: { FIXTURE_MODE: "true", PAYMENT_PROVIDER: process.env.ND_E2E_PAYMENT_PROVIDER === "stripe-test" ? "stripe-test" : "test-balance" } },
            // That second server keeps its own object state, so two workerd processes never share a storage directory.
            ...(process.env.ND_E2E_STATE ? { persistState: { path: process.env.ND_E2E_STATE } } : {}),
            remoteBindings: false,
          }
        : // AI Search (SITE_SEARCH) has no local mode, so remote bindings would open a session to the deployed instance with
          // the developer's login on every `npm run dev`. Off: locally /.well-known/search answers from fixtures in fixture
          // mode and 503 otherwise. e2e runs in fixture mode with no Cloudflare login (amended 2026-12-02, destination-pages-seo).
          { remoteBindings: false },
    ),
  ],
  // Browser baseline (tech.md): esbuild fails on syntax above it.
  build: {
    target: ["chrome111", "edge111", "safari16.4", "ios16.4"],
    modulePreload: { resolveDependencies: (_file, deps) => deps.filter((d) => !ENTRY_CHUNK.test(d)) },
    ...(process.env.ND_E2E === "true" && process.env.ND_E2E_OUTDIR ? { outDir: process.env.ND_E2E_OUTDIR } : {}),
  },
  define: {
    __APP_VERSION__: JSON.stringify(process.env.GITHUB_SHA ?? "dev"),
    __TURNSTILE_SITE_KEY__: JSON.stringify(turnstileSiteKey(command)),
  },
}));




