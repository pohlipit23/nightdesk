import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";

const BUILD = existsSync("dist/client/index.html") ? "dist/client" : null;
const ENTRY = /(^|\/)index-[^/]+\.js$/;

describe.skipIf(!BUILD)("built index.html", () => {
  const html = BUILD ? readFileSync(join(BUILD, "index.html"), "utf8") : "";
  const hrefs = (rel: string) => [...html.matchAll(new RegExp(`<link[^>]*rel="${rel}"[^>]*href="([^"]+)"`, "g"))].map((m) => m[1]);

  it("has no modulepreload for the entry chunk", () => {
    expect(hrefs("modulepreload").filter((h) => ENTRY.test(h))).toEqual([]);
  });
  it("preloads the search door chunk and its css", () => {
    expect(hrefs("modulepreload").some((h) => /\/search-door-[^/]+\.js$/.test(h))).toBe(true);
    expect(hrefs("preload").some((h) => /\/search-door-[^/]+\.css$/.test(h))).toBe(true);
  });
  it("preloads the two first-paint fonts and preconnects to Turnstile", () => {
    const fonts = hrefs("preload");
    expect(fonts.some((h) => /newsreader-latin-400-normal-[^/]+\.woff2$/.test(h))).toBe(true);
    expect(fonts.some((h) => /bodoni-moda-latin-700-normal-[^/]+\.woff2$/.test(h))).toBe(true);
    expect(hrefs("preconnect")).toContain("https://challenges.cloudflare.com");
  });
  it("has no dead preload link", () => {
    for (const h of [...hrefs("preload"), ...hrefs("modulepreload")]) expect(existsSync(join(BUILD!, h)), h).toBe(true);
  });
});

describe("check-bundle-size.mjs budget edges", () => {
  const script = resolve("scripts/check-bundle-size.mjs");
  let dir = "";
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  function jsOfGzipSize(target: number): Buffer {
    const base = randomBytes(target + 200);
    for (let n = target - 200; n <= target + 200; n++) {
      const buf = base.subarray(0, n);
      if (gzipSync(buf).length === target) return buf;
    }
    throw new Error(`cannot build a ${target} byte gzip file`);
  }
  function run(jsBytes: number) {
    dir = mkdtempSync(join(tmpdir(), "nd-size-"));
    mkdirSync(join(dir, "dist", "assets"), { recursive: true });
    writeFileSync(join(dir, "dist", "index.html"), '<script type="module" src="/assets/index-a.js"></script><link rel="stylesheet" href="/assets/index-a.css">');
    writeFileSync(join(dir, "dist", "assets", "index-a.js"), jsOfGzipSize(jsBytes));
    writeFileSync(join(dir, "dist", "assets", "index-a.css"), "body{margin:0}");
    return spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8" });
  }
  const BUDGET = 200 * 1024;
  it("passes just under and at the budget", () => {
    expect(run(BUDGET - 1).status).toBe(0);
    expect(run(BUDGET).status).toBe(0);
  });
  it("fails just over the budget", () => {
    const r = run(BUDGET + 1);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/over budget/);
  });
});



