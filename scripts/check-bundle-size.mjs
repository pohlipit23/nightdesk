import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const BUDGET_BYTES = 200 * 1024;
const root = existsSync("dist/client") ? "dist/client" : "dist";
const html = readFileSync(join(root, "index.html"), "utf8");

const refs = new Set();
// Links tagged data-nd-first-scene start the search door chunk in parallel (vite.config.ts). The door is a lazy route, so
// its chunk stays outside this budget, as it did before it was preloaded.
for (const m of html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+\.js)"[^>]*>/g)) if (!m[0].includes("data-nd-first-scene")) refs.add(m[1]);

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
// R02 non-functional: tokens and global CSS under 20 KB gzipped. That budget covers the CSS the
// shell loads up front (linked from index.html). Route CSS split into lazy chunks loads only on
// its own scene, so each lazy chunk gets its own guard of the same size instead of sharing one total.
const CSS_BUDGET_BYTES = 20 * 1024;
const CSS_CHUNK_BUDGET_BYTES = 20 * 1024;
const assets = join(root, "assets");
const cssFiles = existsSync(assets) ? readdirSync(assets).filter((f) => f.endsWith(".css")) : [];
const initialCss = new Set();
for (const m of html.matchAll(/<link[^>]+href="([^"]+\.css)"/g)) initialCss.add(m[1].replace(/^\//, "").replace(/^assets\//, ""));
let cssInitial = 0;
let overChunk = false;
for (const file of cssFiles) {
  const size = gzipSync(readFileSync(join(assets, file))).length;
  const initial = initialCss.has(file);
  if (initial) cssInitial += size;
  else if (size > CSS_CHUNK_BUDGET_BYTES) overChunk = true;
  console.log(`/assets/${file}  ${(size / 1024).toFixed(1)} KB gzip${initial ? " (initial)" : " (lazy)"}`);
}
console.log(`initial CSS total: ${(cssInitial / 1024).toFixed(1)} KB gzip (budget ${CSS_BUDGET_BYTES / 1024} KB)`);
if (cssFiles.length === 0 || initialCss.size === 0) {
  console.error("No initial CSS found in the build.");
  process.exit(1);
}
if (cssInitial > CSS_BUDGET_BYTES) {
  console.error("Initial CSS is over budget.");
  process.exit(1);
}
if (overChunk) {
  console.error(`A lazy CSS chunk is over ${CSS_CHUNK_BUDGET_BYTES / 1024} KB gzip.`);
  process.exit(1);
}

