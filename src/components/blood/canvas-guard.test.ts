import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

// R07.6.8, "Rules changed 5": canvas drawing and animation frames belong to src/components/blood/. Elsewhere under src/
// only the files below may use requestAnimationFrame, each for a reason that is not a canvas, and none may draw on one.
const ROOT = process.cwd();
const ALLOWED_RAF = new Map<string, string>([
  ["src/features/search/hall.tsx", "the hall's pointer tilt and its resize measure, one write per frame; no canvas"],
  ["src/components/stay/stay-summary.tsx", "scrolls the summary into view after it opens; no canvas"],
]);
const BLOOD_DIR = "src/components/blood/";

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]));
}

const sources = walk(join(ROOT, "src"))
  .map((full) => ({ path: relative(ROOT, full).split(sep).join("/"), full }))
  .filter(({ path }) => /\.(ts|tsx)$/.test(path) && !/\.test\.(ts|tsx)$/.test(path));

const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("canvas guard (R07.6.8)", () => {
  it("finds the source files", () => {
    expect(sources.length).toBeGreaterThan(50);
    expect(sources.some(({ path }) => path === "src/components/blood/use-blood.ts")).toBe(true);
  });

  it("allows getContext( only under src/components/blood/", () => {
    const offenders = sources
      .filter(({ path }) => !path.startsWith(BLOOD_DIR))
      .filter(({ full }) => /\.getContext\(/.test(strip(readFileSync(full, "utf8"))))
      .map(({ path }) => path);
    expect(offenders).toEqual([]);
  });

  it("allows requestAnimationFrame only under src/components/blood/ and the listed files", () => {
    const offenders = sources
      .filter(({ path }) => !path.startsWith(BLOOD_DIR) && !ALLOWED_RAF.has(path))
      .filter(({ full }) => /requestAnimationFrame/.test(strip(readFileSync(full, "utf8"))))
      .map(({ path }) => path);
    expect(offenders).toEqual([]);
  });

  it("lists only files that still use requestAnimationFrame, so the allowance cannot go stale", () => {
    const stale = [...ALLOWED_RAF.keys()].filter((path) => {
      const found = sources.find((s) => s.path === path);
      return found === undefined || !/requestAnimationFrame/.test(strip(readFileSync(found.full, "utf8")));
    });
    expect(stale).toEqual([]);
  });

  it("keeps the guard able to fail: a canvas call outside the folder is reported", () => {
    const outside = "const c = el.getContext('2d'); requestAnimationFrame(draw);";
    expect(/\.getContext\(/.test(strip(outside))).toBe(true);
    expect(/requestAnimationFrame/.test(strip(outside))).toBe(true);
  });
});
