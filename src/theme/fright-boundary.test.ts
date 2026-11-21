import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
const SCANNED = /\.(ts|tsx|css|html)$/;
const ATTRIBUTE_NAMES = ["data-fright", "data-motion", "nd-fright", "prefers-reduced-motion"];
const LEVEL_API = ["useFrightLevel", "setFrightLevel", "getFrightLevel", "subscribeFright"];
const LEVEL_API_ALLOWED = new Set(["src/components/brand-lamp.tsx", "src/sound/use-sound.ts"]);

interface Source {
  path: string;
  content: string;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

function sourcesOutsideTheme(): Source[] {
  return walk(SRC)
    .map((full) => relative(process.cwd(), full).split(sep).join("/"))
    .filter((path) => SCANNED.test(path) && !path.startsWith("src/theme/"))
    .map((path) => ({ path, content: readFileSync(join(process.cwd(), path), "utf8") }));
}

export function attributeViolations(sources: Source[]): string[] {
  return sources.filter((s) => ATTRIBUTE_NAMES.some((n) => s.content.includes(n))).map((s) => s.path);
}

export function levelApiViolations(sources: Source[]): string[] {
  return sources
    .filter((s) => !LEVEL_API_ALLOWED.has(s.path) && LEVEL_API.some((n) => s.content.includes(n)))
    .map((s) => s.path);
}

describe("fright boundary", () => {
  it("keeps the level attributes and the media query inside src/theme", () => {
    expect(attributeViolations(sourcesOutsideTheme())).toEqual([]);
  });

  it("limits the level API to the brand lamp and the sound bridge", () => {
    expect(levelApiViolations(sourcesOutsideTheme())).toEqual([]);
  });

  it("fails on a file that breaks both rules", () => {
    const fixture: Source = {
      path: "src/features/example.ts",
      content: readFileSync(join(SRC, "theme/fixtures/boundary-violation.fixture"), "utf8"),
    };
    expect(attributeViolations([fixture])).toEqual([fixture.path]);
    expect(levelApiViolations([fixture])).toEqual([fixture.path]);
  });
});
