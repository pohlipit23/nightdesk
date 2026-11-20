import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { checkText } from "./lint-tokens-rules.mjs";

const SCANNED = /\.(ts|tsx|jsx|css|html)$/;
const SKIPPED = /(?:^|\/)node_modules\//;

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function lintTree(root) {
  const lines = [];
  const files = walk(join(root, "src")).map((full) => ({ full, path: relative(root, full).split(sep).join("/") }));
  for (const { full, path } of files) {
    if (!SCANNED.test(path) || SKIPPED.test(path)) continue;
    for (const violation of checkText(readFileSync(full, "utf8"), path)) {
      lines.push(`${path}:${violation.line}: ${violation.message}`);
    }
  }
  return lines;
}

const rootFlag = process.argv.indexOf("--root");
const root = resolve(rootFlag > -1 ? (process.argv[rootFlag + 1] ?? ".") : ".");
const violations = lintTree(root);
for (const line of violations) console.error(line);
process.exit(violations.length > 0 ? 1 : 0);

