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
// The budget is the tokens and global CSS (design-system: under 20 KB gzipped): the sheets index.html links.
// Each lazy route's own sheet is listed for information; it loads only with its route.
const CSS_BUDGET_BYTES = 20 * 1024;
const assets = join(root, "assets");
const cssFiles = existsSync(assets) ? readdirSync(assets).filter((f) => f.endsWith(".css")) : [];
const initialCss = new Set([...html.matchAll(/<link[^>]+href="\/?assets\/([^"]+\.css)"/g)].map((m) => m[1]));
const missingCss = [...initialCss].filter((file) => !cssFiles.includes(file));
if (missingCss.length > 0) {
  console.error(`index.html links CSS that is not in the build: ${missingCss.join(", ")}`);
  process.exit(1);
}
let cssTotal = 0;
for (const file of cssFiles) {
  const size = gzipSync(readFileSync(join(assets, file))).length;
  if (initialCss.has(file)) cssTotal += size;
  console.log(`/assets/${file}  ${(size / 1024).toFixed(1)} KB gzip${initialCss.has(file) ? " (initial)" : ""}`);
}
console.log(`Initial CSS total: ${(cssTotal / 1024).toFixed(1)} KB gzip (budget ${CSS_BUDGET_BYTES / 1024} KB)`);
if (cssFiles.length === 0 || initialCss.size === 0) {
  console.error("No CSS found in the build.");
  process.exit(1);
}
if (cssTotal > CSS_BUDGET_BYTES) {
  console.error("CSS is over budget.");
  process.exit(1);
}
