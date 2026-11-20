import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const BUDGET_BYTES = 200 * 1024;
const root = existsSync("dist/client") ? "dist/client" : "dist";
const html = readFileSync(join(root, "index.html"), "utf8");

const refs = new Set();
for (const m of html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+\.js)"/g)) refs.add(m[1]);

let total = 0;
for (const ref of refs) {
  const file = join(root, ref.replace(/^\//, ""));
  const size = gzipSync(readFileSync(file)).length;
  total += size;
  console.log(`${ref}  ${(size / 1024).toFixed(1)} KB gzip`);
}
console.log(`initial JS total: ${(total / 1024).toFixed(1)} KB gzip (budget ${BUDGET_BYTES / 1024} KB)`);
if (refs.size === 0 || readdirSync(root).length === 0) {
  console.error("No initial JS found in index.html.");
  process.exit(1);
}
if (total > BUDGET_BYTES) {
  console.error("Initial JS is over budget.");
  process.exit(1);
}
// The design-system budget is for the tokens and global CSS (R01: under 20 KB gzipped), which is the CSS the first
// page links. Route CSS loads with its lazy route; all CSS together has a looser ceiling so growth stays visible.
const CSS_BUDGET_BYTES = 20 * 1024;
const ALL_CSS_BUDGET_BYTES = 40 * 1024;
const assets = join(root, "assets");
const cssFiles = existsSync(assets) ? readdirSync(assets).filter((f) => f.endsWith(".css")) : [];
const initialCss = new Set();
for (const m of html.matchAll(/<link[^>]+href="\/?assets\/([^"]+\.css)"/g)) initialCss.add(m[1]);
let cssTotal = 0;
let initialTotal = 0;
for (const file of cssFiles) {
  const size = gzipSync(readFileSync(join(assets, file))).length;
  cssTotal += size;
  if (initialCss.has(file)) initialTotal += size;
  console.log(`/assets/${file}  ${(size / 1024).toFixed(1)} KB gzip${initialCss.has(file) ? " (initial)" : ""}`);
}
console.log(`initial CSS: ${(initialTotal / 1024).toFixed(1)} KB gzip (budget ${CSS_BUDGET_BYTES / 1024} KB)`);
console.log(`CSS total: ${(cssTotal / 1024).toFixed(1)} KB gzip (budget ${ALL_CSS_BUDGET_BYTES / 1024} KB)`);
if (cssFiles.length === 0 || initialCss.size === 0) {
  console.error("No CSS found in the build, or none linked from index.html.");
  process.exit(1);
}
if (initialTotal > CSS_BUDGET_BYTES) {
  console.error("Initial CSS is over budget.");
  process.exit(1);
}
if (cssTotal > ALL_CSS_BUDGET_BYTES) {
  console.error("CSS is over budget.");
  process.exit(1);
}
