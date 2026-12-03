// Open Graph cards for the home page and the twelve destination pages (.kiro/specs/destination-pages-seo, design
// component 5). Run by hand against a local preview of a fresh build; it is not part of `npm run build`, so CI needs no
// browser to build. Output: public/og/home.png and public/og/<slug>.png, 1200 by 630, committed.
//
//   npm run build ; npx vite preview --port 4180      (in a second terminal)
//   node scripts/og-images.mjs --base http://localhost:4180
//
// The cards read the city list from the preview's own /hotels page and the colours and fonts from its built CSS, so
// every value is a token. They show the city name and a plain line only: no photographs and no hotel names.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const at = args.indexOf("--base");
const base = (at >= 0 ? args[at + 1] : undefined) ?? "http://localhost:4173";
const OUT = "public/og";
const WIDTH = 1200;
const HEIGHT = 630;

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

async function text(path) {
  const res = await fetch(new URL(path, base));
  if (!res.ok) throw new Error(`${path} answered ${res.status}; is the preview running at ${base}?`);
  return res.text();
}

/** The cities as the built hub lists them: slug and name. */
function citiesOf(hubHtml) {
  const list = [...hubHtml.matchAll(/<li><a href="\/hotels\/([a-z-]+)">([^<]+) hotels<\/a>/g)].map((m) => ({ slug: m[1], name: m[2] }));
  if (list.length !== 12) throw new Error(`expected 12 cities on /hotels, found ${list.length}`);
  return list;
}

const DRIPS = [
  [40, 7, 300], [120, 4, 180], [210, 9, 420], [330, 5, 240], [430, 6, 360], [560, 4, 150], [650, 8, 400],
  [760, 5, 260], [880, 7, 330], [990, 4, 200], [1090, 9, 440], [1160, 5, 280],
]
  .map(([x, w, h]) => `<rect x="${x}" y="0" width="${w}" height="${h}" rx="${w / 2}"/>`)
  .join("");

function card(styles, { kicker, title, line }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
${styles.map((href) => `<link rel="stylesheet" href="${esc(href)}">`).join("\n")}
<style>
  html, body { margin: 0; width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; }
  body {
    position: relative; color: var(--nd-bone); font-family: var(--nd-font-ui);
    background:
      linear-gradient(color-mix(in srgb, var(--nd-shade) 45%, transparent), color-mix(in srgb, var(--nd-shade) 85%, transparent)),
      var(--nd-damask-pattern) 0 0 / var(--nd-damask-tile),
      var(--nd-damask);
  }
  .drips { position: absolute; inset: 0 0 auto 0; width: 100%; height: 100%; fill: var(--nd-blood); }
  .drips .base { fill: var(--nd-blood-dry); }
  .panel {
    position: absolute; left: var(--nd-space-8); right: var(--nd-space-8); bottom: var(--nd-space-8);
    padding: var(--nd-space-7) var(--nd-space-8); display: grid; gap: var(--nd-space-4);
    background: var(--nd-ground-raised); border-radius: var(--nd-radius-2);
    box-shadow: var(--nd-shadow-keyline), var(--nd-shadow-4);
  }
  .kicker { margin: 0; font-family: var(--nd-font-display); font-weight: var(--nd-weight-medium); font-size: var(--nd-text-6);
    letter-spacing: var(--nd-tracking-label); color: var(--nd-brass-bright); }
  h1 { margin: 0; font-family: var(--nd-font-display); font-weight: var(--nd-weight-bold); line-height: var(--nd-leading-tight);
    font-size: calc(var(--nd-text-8) * 2); }
  p.line { margin: 0; font-size: var(--nd-text-7); line-height: var(--nd-leading-snug); }
  .host { position: absolute; right: var(--nd-space-8); top: var(--nd-space-6); margin: 0; font-family: var(--nd-font-mono);
    font-size: var(--nd-text-4); color: var(--nd-bone-dim); }
</style></head><body>
<svg class="drips" viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="none" aria-hidden="true"><rect class="base" x="0" y="0" width="${WIDTH}" height="12"/>${DRIPS}</svg>
<p class="host">nightdesk.09-09-09.com</p>
<div class="panel"><p class="kicker">${esc(kicker)}</p><h1>${esc(title)}</h1><p class="line">${esc(line)}</p></div>
</body></html>`;
}

const homeHtml = await text("/");
const styles = [...homeHtml.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+\.css)"/g)].map((m) => new URL(m[1], base).href);
if (styles.length === 0) throw new Error("no stylesheet linked from the preview's index.html");
const cities = citiesOf(await text("/hotels"));

const cards = [
  { slug: "home", kicker: "Night Desk", title: "Hotels", line: "The full price, taxes and cancellation terms before you pay" },
  ...cities.map((c) => ({ slug: c.slug, kicker: "Night Desk", title: c.name, line: "Taxes, fees and cancellation terms" })),
];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1, javaScriptEnabled: true });
  const page = await context.newPage();
  // Start on the preview's origin, so the card's stylesheets and fonts load as same-origin files.
  await page.goto(new URL("/robots.txt", base).href);
  for (const c of cards) {
    await page.setContent(card(styles, c), { waitUntil: "load" });
    await page.evaluate("document.fonts.ready.then(() => undefined)");
    const path = join(OUT, `${c.slug}.png`);
    await page.screenshot({ path, clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } });
    console.log(`wrote ${path}`);
  }
} finally {
  await browser.close();
}
