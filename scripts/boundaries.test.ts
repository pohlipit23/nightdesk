import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const SKIP_DIRS = new Set(["node_modules", "__snapshots__", ".wrangler"]);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function files(dirs: string[]): { rel: string; text: string }[] {
  return dirs.flatMap((d) =>
    walk(join(root, d)).map((f) => ({
      rel: relative(root, f).split(sep).join("/"),
      text: readFileSync(f, "utf8"),
    })),
  );
}

// This file holds the patterns it searches for, so it is left out of its own scan.
const SELF = "scripts/boundaries.test.ts";
const isTestFile = (rel: string) => isTest(rel) || /\/test-[a-z-]+\.ts$/.test(rel);
const isTest = (rel: string) => /\.test\.ts$/.test(rel);

describe("boundary and secret smoke checks", () => {
  it("writes to the Cache API only from worker/lib/cache.ts", () => {
    const offenders = files(["worker"])
      .filter((f) => !isTest(f.rel) && f.rel !== "worker/lib/cache.ts")
      .filter((f) => /caches\.default\.put|\.put\(\s*new Request|cache\.put\(/.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("declares no KV, D1, R2 or Queue bindings in worker code", () => {
    const offenders = files(["worker"])
      .filter((f) => !isTest(f.rel) && f.rel !== "worker/lib/cache.ts")
      .filter((f) => /\b(KVNamespace|D1Database|R2Bucket|Queue)\b/.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("contains no key-shaped strings", () => {
    const patterns = [
      /\bsk_(?:live|test)_[A-Za-z0-9]{16,}/,
      /\bAKIA[0-9A-Z]{16}\b/,
      /\bgh[pousr]_[A-Za-z0-9]{30,}/,
      /\bBearer\s+[A-Za-z0-9._-]{24,}/,
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
      /\b(?:api[_-]?key|secret)["']?\s*[:=]\s*["'][A-Za-z0-9_-]{24,}["']/i,
    ];
    const offenders = files(["worker", "shared", "fixtures", "scripts"])
      .filter((f) => f.rel !== SELF)
      // Tests and test utilities hold invented placeholder secrets such as "test-session-secret-...".
      .filter((f) => patterns.some((p) => p.test(f.text) && !(isTestFile(f.rel) && p === patterns[5])))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("keeps partner paths inside worker/partner/", () => {
    const partnerPath = /["'`]\/?hotels\/(?:places|search|properties)\b|["'`]\/?shopping\//;
    const offenders = files(["worker", "shared"])
      .filter((f) => !isTest(f.rel) && !f.rel.startsWith("worker/partner/"))
      .filter((f) => partnerPath.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });
});
